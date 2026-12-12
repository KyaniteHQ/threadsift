import { useCallback, useId, useState } from "react";
import type { ReactNode } from "react";

import {
  SETUP_ROUTINES,
  THREADSIFT_BOT_TEMPLATE_URL,
} from "../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotAddress, GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { Alert } from "./Alert.tsx";
import { BOT_SETUP_TEXT, ROUTINE_NOTES } from "./bot-setup-text.ts";
import type { BotSetupLoad } from "./BotSetupPage.tsx";
import { BotSetupTask } from "./BotSetupTask.tsx";
import { BotSetupToken } from "./BotSetupToken.tsx";
import { BotSetupWebhook } from "./BotSetupWebhook.tsx";
import { Command } from "./Command.tsx";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";
import type { Loaded } from "./settings-load-types.ts";
import { useSaved } from "./use-settings-load.ts";

function Step({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  const id = useId();

  return (
    <li className="bs-step" aria-labelledby={id}>
      <h2 id={id} className="rd-h bs-h">
        {title}
      </h2>
      {children}
    </li>
  );
}

function AddStep() {
  return (
    <Step title={BOT_SETUP_TEXT.step1Title}>
      <p>{BOT_SETUP_TEXT.step1Body}</p>
      <p>{BOT_SETUP_TEXT.routinesLead}</p>
      <ul className="bs-routines" role="list">
        {SETUP_ROUTINES.map((name) => (
          <li key={name}>
            <code>{name}</code>
            <span className="fld-help">{ROUTINE_NOTES[name]}</span>
          </li>
        ))}
      </ul>
      <p className="label">{BOT_SETUP_TEXT.templateLabel}</p>
      <Command text={THREADSIFT_BOT_TEMPLATE_URL} />
      <a
        className="fl-link bs-open"
        href={THREADSIFT_BOT_TEMPLATE_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        {BOT_SETUP_TEXT.templateOpen}
      </a>
    </Step>
  );
}

function Address({ address }: Readonly<{ address: Loaded<GrokBotAddress> }>) {
  if (address.kind === "failed") return <Alert text={GROK_BOT_TEXT.loadFailed} />;

  const { view } = address;

  switch (view.state) {
    case "unset":
      return <p>{BOT_SETUP_TEXT.addressUnset}</p>;
    case "unusable":
      return <p>{BOT_SETUP_TEXT.addressUnusable}</p>;
    case "usable":
      return (
        <>
          <p className="label">{BOT_SETUP_TEXT.addressLabel}</p>
          <Command text={view.origin} />
          <p className="fld-help">{BOT_SETUP_TEXT.addressHelp}</p>
        </>
      );
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

function AddressStep({ address }: Readonly<{ address: Loaded<GrokBotAddress> }>) {
  return (
    <Step title={BOT_SETUP_TEXT.step2Title}>
      <p>{BOT_SETUP_TEXT.step2Body}</p>
      <Address address={address} />
      <BotSetupToken />
    </Step>
  );
}

function WebhookStep({
  loaded,
  saved,
}: Readonly<{ loaded: Loaded<GrokBotView>; saved: (view: GrokBotView) => void }>) {
  return (
    <Step title={BOT_SETUP_TEXT.step3Title}>
      <p>{BOT_SETUP_TEXT.step3Body}</p>
      {loaded.kind === "ready" ? (
        <BotSetupWebhook view={loaded.view} changed={saved} />
      ) : (
        <Alert text={GROK_BOT_TEXT.loadFailed} />
      )}
    </Step>
  );
}

export function BotSetupSteps({ initial }: Readonly<{ initial: BotSetupLoad }>) {
  const { saved: updated, ready } = useSaved<GrokBotView>();
  const loaded = updated ?? initial.view;
  const [revision, setRevision] = useState(0);

  const saved = useCallback(
    (view: GrokBotView) => {
      ready(view);
      setRevision((current) => current + 1);
    },
    [ready],
  );

  return (
    <>
      <p className="fld-help">{BOT_SETUP_TEXT.pageIntro}</p>
      <ol className="bs-steps" role="list">
        <AddStep />
        <AddressStep address={initial.address} />
        <WebhookStep loaded={loaded} saved={saved} />
        <Step title={BOT_SETUP_TEXT.step4Title}>
          <p>{BOT_SETUP_TEXT.step4Body}</p>
          <BotSetupTask key={revision} view={loaded.kind === "ready" ? loaded.view : null} />
        </Step>
      </ol>
    </>
  );
}
