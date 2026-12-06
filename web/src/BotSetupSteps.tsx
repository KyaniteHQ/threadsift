import { type ReactNode, useId } from "react";

import {
  type GrokBotView,
  SETUP_ROUTINES,
  THREADSIFT_BOT_TEMPLATE_URL,
} from "../../src/core/contract/grok-bot-contract.ts";
import { Alert } from "./Alert.tsx";
import { BOT_SETUP_TEXT, ROUTINE_NOTES } from "./bot-setup-text.ts";
import { BotSetupTask } from "./BotSetupTask.tsx";
import { BotSetupToken } from "./BotSetupToken.tsx";
import { Command } from "./Command.tsx";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";
import { GrokBotWebhookForm } from "./GrokBotSection.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { useLoaded } from "./use-settings-load.ts";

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

function AddressStep() {
  return (
    <Step title={BOT_SETUP_TEXT.step2Title}>
      <p>{BOT_SETUP_TEXT.step2Body}</p>
      <p className="label">{BOT_SETUP_TEXT.addressLabel}</p>
      <Command text={window.location.origin} />
      <p className="fld-help">{BOT_SETUP_TEXT.addressHelp}</p>
      <BotSetupToken />
    </Step>
  );
}

export function BotSetupSteps({ initial }: Readonly<{ initial: Loaded<GrokBotView> }>) {
  const { loaded, ready } = useLoaded(initial);

  return (
    <>
      <p className="fld-help">{BOT_SETUP_TEXT.pageIntro}</p>
      <ol className="bs-steps" role="list">
        <AddStep />
        <AddressStep />
        <Step title={BOT_SETUP_TEXT.step3Title}>
          <p>{BOT_SETUP_TEXT.step3Body}</p>
          {loaded.kind === "ready" ? (
            <GrokBotWebhookForm view={loaded.view} changed={ready} only="save" />
          ) : (
            <Alert text={GROK_BOT_TEXT.loadFailed} />
          )}
        </Step>
        <Step title={BOT_SETUP_TEXT.step4Title}>
          <p>{BOT_SETUP_TEXT.step4Body}</p>
          <BotSetupTask view={loaded.kind === "ready" ? loaded.view : null} />
        </Step>
      </ol>
    </>
  );
}
