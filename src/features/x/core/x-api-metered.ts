import { X_API_USAGE_READ_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort, loggable } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { XApiAnswer } from "./x-api-answer.ts";
import type { CallEnd, PaidCall } from "./x-api-answers.ts";
import { microsOf } from "./x-api-plan.ts";
import type { Resources, XApiAsked } from "./x-api-plan.ts";
import { resourcesOf } from "./x-api-posts.ts";
import { UNREACHABLE, xApiSend } from "./x-api-request.ts";
import type { Delivery, XApiCall } from "./x-api-request.ts";
import { reserved, settled, utcDayOf } from "./x-api-spend.ts";
import type { Charge, ItemLimit } from "./x-api-spend.ts";

export interface Meter {
  readonly db: Database;
  readonly dayLimitMicros: number;
  readonly item: ItemLimit | null;
  readonly call?: PaidCall;
  readonly price: Price;
}

type Price =
  | { readonly kind: "resources"; readonly worst: Resources }
  | { readonly kind: "flat"; readonly micros: number };

export interface Metered {
  readonly answer: XApiAnswer;
  readonly charge: Charge;
}

const OK = 200;

const CLIENT_ERRORS = { from: 400, below: 500 };

const UNCHARGED: Charge = { micros: 0, posts: 0, users: 0 };

function worstOf(price: Readonly<Price>): Charge {
  return price.kind === "flat"
    ? { micros: price.micros, posts: 0, users: 0 }
    : { micros: microsOf(price.worst), ...price.worst };
}

function failed(status: number): boolean {
  return status >= CLIENT_ERRORS.from && status < CLIENT_ERRORS.below;
}

export function chargeOf(price: Readonly<Price>, delivery: Readonly<Delivery>): Charge {
  if (delivery.kind === "not-sent") return UNCHARGED;

  if (delivery.kind === "unknown") return worstOf(price);

  if (failed(delivery.status)) return UNCHARGED;

  if (delivery.status !== OK || price.kind === "flat") return worstOf(price);

  const counted = resourcesOf(delivery.text);

  return counted === null ? worstOf(price) : { micros: microsOf(counted), ...counted };
}

function endOf(answer: Readonly<XApiAnswer>, charge: Readonly<Charge>): CallEnd {
  if (answer.kind === "ok") return { kind: "answered", text: answer.text };

  return { kind: charge.micros === 0 ? "unbilled" : "lost" };
}

export async function meteredGet(
  meter: Readonly<Meter>,
  call: Readonly<XApiCall>,
): Promise<Metered | null> {
  const reservation = {
    day: utcDayOf(Date.now()),
    worstMicros: worstOf(meter.price).micros,
    item: meter.item,
    call: meter.call,
  };

  if (!(await reserved(meter.db, reservation, meter.dayLimitMicros))) return null;

  const { answer, delivery } = await xApiSend(call);
  const charge = chargeOf(meter.price, delivery);

  await bestEffort(
    { event: "x-api-charge-not-settled", fields: { day: loggable(reservation.day) } },
    () => settled(meter.db, reservation, charge, endOf(answer, charge)),
  );

  return { answer, charge };
}

export function answeredBefore(asked: Readonly<XApiAsked>, text: string | null): Metered {
  return {
    answer: text === null ? UNREACHABLE : { kind: "ok", text },
    charge: worstOf({ kind: "resources", worst: asked.worst }),
  };
}

export function meteredUsageRead(
  { db, network, config }: Readonly<Pick<Ports, "db" | "config" | "network">>,
  dayLimitMicros: number,
  call: Readonly<Pick<XApiCall, "token" | "path" | "signal">>,
): Promise<Metered | null> {
  return meteredGet(
    {
      db,
      dayLimitMicros,
      item: null,
      price: { kind: "flat", micros: X_API_USAGE_READ_MICROS },
    },
    {
      request: network.request,
      origin: config.xApiOrigin,
      token: call.token,
      path: call.path,
      signal: call.signal,
    },
  );
}
