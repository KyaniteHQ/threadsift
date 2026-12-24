import { signedOutInAnotherTab } from "./database-storage.ts";

export type Outcome = "done" | "unconfirmed" | "other";

interface Hold {
  armed: boolean;
  signingOut: boolean;
  spent: boolean;
  send: () => Promise<Outcome>;
  sending: () => boolean;
}

let held: Hold | null = null;

let recovering: Promise<boolean> | null = null;

export function holdActivation() {
  const mine: Hold = {
    armed: false,
    signingOut: false,
    spent: false,
    send: () => Promise.resolve("other"),
    sending: () => false,
  };

  held = mine;

  return {
    arm(armed: boolean, send: Hold["send"], sending: Hold["sending"]): void {
      mine.armed = armed;
      mine.send = send;
      mine.sending = sending;
    },
    renew(): void {
      mine.spent = false;
    },
    release(): void {
      if (held === mine) held = null;
    },
  };
}

function live(hold: Readonly<Hold>): boolean {
  return held === hold && hold.armed && !hold.signingOut && !hold.spent && !signedOutInAnotherTab();
}

async function attempt(hold: Readonly<Hold>): Promise<"done" | "failed" | "stopped"> {
  const joined = hold.sending();
  const first = await hold.send();

  if (first === "done") return "done";

  if (first !== "unconfirmed" || !joined) return "failed";

  if (!live(hold)) return "stopped";

  return (await hold.send()) === "done" ? "done" : "failed";
}

export function stopActivation(): void {
  if (held !== null) held.signingOut = true;
}

export function resumeActivation(): void {
  if (held !== null) held.signingOut = false;
}

export function settleActivation(): Promise<boolean> {
  const hold = held;

  if (hold === null || !live(hold)) return Promise.resolve(false);

  if (recovering !== null) return recovering;

  const mine = attempt(hold)
    .then((ended) => {
      if (ended !== "stopped") hold.spent = true;

      return ended === "done";
    })
    .finally(() => {
      recovering = null;
    });

  recovering = mine;

  return mine;
}
