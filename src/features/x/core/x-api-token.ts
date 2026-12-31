import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { X_API_BUDGET_WAIT, X_API_RATE_WAIT } from "../../../core/contract/job-contract.ts";
import type { SealedCredentialState } from "../../../core/contract/sealed-credential.ts";
import {
  X_API_CHECK_LIMIT_MICROS,
  X_API_DAY_LIMIT_MICROS,
  X_API_ITEM_LIMIT_MICROS,
  refusedXApi,
} from "../../../core/contract/x-api-contract.ts";
import type {
  XApiLimits,
  XApiLimitsWrite,
  XApiRefused,
  XApiSettingsView,
  XApiTokenInput,
  XApiVerifyResult,
} from "../../../core/contract/x-api-contract.ts";
import { writeWakingFetches } from "../../../core/jobs/job-waiting.ts";
import { OWED_X_TASK, owedReadsDue } from "../../../core/jobs/scheduled-run.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { SEALED_AS, sealedCredentialState } from "../../../core/kernel/sealed-secret.ts";
import { xApiSettings } from "../../../core/schema/schema.ts";
import { CREDITS_PATH, balanceMicrosOf, balanceUsdOf } from "./x-api-credits.ts";
import { meteredUsageRead } from "./x-api-metered.ts";
import { spentOn, utcDayOf } from "./x-api-spend.ts";
import { balanceForgotten, balanceLearned } from "./x-check-state.ts";
import { checkView } from "./x-check-view.ts";

type XApiPorts = Pick<Ports, "db" | "secrets">;

type WakePorts = Pick<Ports, "db" | "jobs">;

type VerifyPorts = XApiPorts & Pick<Ports, "config" | "network">;

export type XApiAuth =
  | { readonly kind: "none" }
  | { readonly kind: "token"; readonly token: string }
  | { readonly kind: "unreadable" };

export interface XApiSaved {
  readonly auth: XApiAuth;
  readonly sealed: string | null;
  readonly limits: XApiLimits;
}

const DEFAULT_LIMITS: XApiLimits = {
  itemLimitMicros: X_API_ITEM_LIMIT_MICROS,
  dayLimitMicros: X_API_DAY_LIMIT_MICROS,
  checkLimitMicros: X_API_CHECK_LIMIT_MICROS,
};

const NONE: XApiAuth = { kind: "none" };

export function missingToken(kind: Exclude<XApiAuth["kind"], "token">) {
  return kind === "none" ? "not-configured" : "secret-missing";
}

export function tokenSaved(): SQL {
  return sql`exists (select 1 from ${xApiSettings} where ${isNotNull(xApiSettings.sealedToken)})`;
}

export async function xApiAuthOf(
  secrets: XApiPorts["secrets"],
  sealed: string | null | undefined,
): Promise<XApiAuth> {
  if (typeof sealed !== "string") return NONE;

  const token = secrets === null ? null : await secrets.open(sealed, SEALED_AS.xApiToken);

  return token === null ? { kind: "unreadable" } : { kind: "token", token };
}

export async function loadXApi({ db, secrets }: Readonly<XApiPorts>): Promise<XApiSaved> {
  const [row] = await db.select().from(xApiSettings).where(eq(xApiSettings.id, 1));

  if (row === undefined) return { auth: NONE, sealed: null, limits: DEFAULT_LIMITS };

  const limits = {
    itemLimitMicros: row.itemLimitMicros,
    dayLimitMicros: row.dayLimitMicros,
    checkLimitMicros: row.checkLimitMicros,
  };

  return {
    auth: await xApiAuthOf(secrets, row.sealedToken),
    sealed: row.sealedToken,
    limits,
  };
}

function tokenStateOf(
  auth: Readonly<XApiAuth>,
  secrets: XApiPorts["secrets"],
): SealedCredentialState {
  return sealedCredentialState(
    secrets,
    auth.kind === "none" ? null : { opened: auth.kind === "token" },
  );
}

export async function xApiTokenState(ports: Readonly<XApiPorts>): Promise<SealedCredentialState> {
  return tokenStateOf((await loadXApi(ports)).auth, ports.secrets);
}

export async function readXApiSettings(ports: Readonly<XApiPorts>): Promise<XApiSettingsView> {
  const now = Date.now();
  const [{ auth, limits }, today, check] = await Promise.all([
    loadXApi(ports),
    spentOn(ports.db, utcDayOf(now)),
    checkView(ports.db, now),
  ]);

  return {
    token: tokenStateOf(auth, ports.secrets),
    ...limits,
    today: { micros: today.micros },
    check,
  };
}

export async function writeStartingXFetches(
  ports: Readonly<WakePorts>,
  ...writes: ReadonlyArray<BatchItem<"sqlite">>
): Promise<void> {
  await writeWakingFetches(ports, [X_API_BUDGET_WAIT, X_API_RATE_WAIT], {
    writes: [evenIfOvertaken(owedReadsDue(ports.db, OWED_X_TASK)), ...writes],
    now: Date.now(),
  });
}

export async function saveXApiToken(
  ports: Readonly<XApiPorts & WakePorts>,
  { token }: Readonly<XApiTokenInput>,
): Promise<XApiSettingsView | XApiRefused> {
  if (ports.secrets === null) return refusedXApi("secret-missing");

  const sealedToken = await ports.secrets.seal(token, SEALED_AS.xApiToken);

  await writeStartingXFetches(
    ports,
    evenIfOvertaken(
      ports.db
        .insert(xApiSettings)
        .values({ id: 1, sealedToken })
        .onConflictDoUpdate({ target: xApiSettings.id, set: { sealedToken } }),
    ),
    evenIfOvertaken(balanceForgotten(ports.db)),
  );

  return readXApiSettings(ports);
}

export async function removeXApiToken(
  ports: Readonly<XApiPorts & WakePorts>,
): Promise<XApiSettingsView> {
  await writeStartingXFetches(
    ports,
    evenIfOvertaken(
      ports.db.update(xApiSettings).set({ sealedToken: null }).where(eq(xApiSettings.id, 1)),
    ),
  );

  return readXApiSettings(ports);
}

function holdsLimits(limits: Readonly<XApiLimits>) {
  return and(
    eq(xApiSettings.itemLimitMicros, limits.itemLimitMicros),
    eq(xApiSettings.dayLimitMicros, limits.dayLimitMicros),
    eq(xApiSettings.checkLimitMicros, limits.checkLimitMicros),
  );
}

export async function saveXApiLimits(
  ports: Readonly<XApiPorts & WakePorts>,
  { previous, ...limits }: Readonly<XApiLimitsWrite>,
) {
  const { db } = ports;
  const saving = db
    .update(xApiSettings)
    .set(limits)
    .where(and(eq(xApiSettings.id, 1), or(holdsLimits(previous), holdsLimits(limits))))
    .returning({ id: xApiSettings.id });

  const resultOf = await writeWakingFetches(ports, X_API_BUDGET_WAIT, {
    writes: [db.insert(xApiSettings).values({ id: 1 }).onConflictDoNothing(), saving],
    when: sql`changes() > 0`,
    now: Date.now(),
  });
  const saved = resultOf?.(saving) ?? [];

  const settings = await readXApiSettings(ports);
  return saved.length === 0 ? ({ reason: "limits-changed", settings } as const) : settings;
}

export async function verifyXApiToken(
  ports: Readonly<VerifyPorts>,
  signal: AbortSignal,
): Promise<XApiVerifyResult> {
  if (ports.secrets === null) return refusedXApi("secret-missing");

  const { auth, sealed, limits } = await loadXApi(ports);

  if (auth.kind !== "token") return refusedXApi(missingToken(auth.kind));

  const sent = await meteredUsageRead(ports, limits.dayLimitMicros, {
    token: auth.token,
    path: CREDITS_PATH,
    signal,
  });

  if (sent === null) return refusedXApi("day-limit");

  const { answer } = sent;

  if (answer.kind === "limited") return refusedXApi("api-rate-limited", null);

  if (answer.kind === "refused") return refusedXApi(answer.reason, answer.status);

  const balanceUsd = balanceUsdOf(answer.text);
  const micros = balanceMicrosOf(answer.text);

  if (balanceUsd === null || micros === null) return refusedXApi("api-answer-refused");

  const sameToken = sql`exists (select 1 from ${xApiSettings} where ${xApiSettings.sealedToken} = ${sealed})`;

  await evenIfOvertaken(balanceLearned(ports.db, micros, sameToken));

  return { kind: "verified", balanceUsd };
}
