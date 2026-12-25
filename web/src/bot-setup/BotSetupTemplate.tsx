import { THREADSIFT_BOT_TEMPLATE_URL } from "../../../src/core/contract/grok-bot-contract.ts";
import { Command } from "../kit/Command.tsx";
import { BOT_SETUP_TEXT } from "./bot-setup-text.ts";
import { BotSetupStep } from "./BotSetupStep.tsx";

export function BotSetupTemplate() {
  return (
    <BotSetupStep title={BOT_SETUP_TEXT.step1Title} help={BOT_SETUP_TEXT.step1Help}>
      <p>{BOT_SETUP_TEXT.step1Body}</p>
      <div>
        <p className="label">{BOT_SETUP_TEXT.templateLabel}</p>
        <Command text={THREADSIFT_BOT_TEMPLATE_URL} />
      </div>
      <a
        className="btn btn-acc"
        href={THREADSIFT_BOT_TEMPLATE_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        {BOT_SETUP_TEXT.templateOpen}
      </a>
    </BotSetupStep>
  );
}
