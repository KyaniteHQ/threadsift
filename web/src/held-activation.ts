export type Outcome = "done" | "unconfirmed" | "other";

interface Hold {
  armed: boolean;
  signingOut: boolean;
  left: boolean;
  send: () => Promise<Outcome>;
  sending: () => boolean;
}

let held: Hold | null = null;

let recovering: Promise<boolean> | null = null;

export function holdActivation() {
  const mine: Hold = {
    armed: false,
    signingOut: false,
    left: false,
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
    release(): void {
      if (held === mine) held = null;
    },
  };
}

function live(hold: Readonly<Hold>): boolean {
  return held === hold && hold.armed && !hold.signingOut && !hold.left;
}

async function recover(hold: Readonly<Hold>): Promise<boolean> {
  const joined = hold.sending();
  const first = await hold.send();

  if (first === "done") return true;

  if (first !== "unconfirmed" || !joined || !live(hold)) return false;

  return (await hold.send()) === "done";
}

export function stopActivation(): void {
  if (held !== null) held.signingOut = true;
}

export function resumeActivation(): void {
  if (held !== null) held.signingOut = false;
}

export function leaveActivation(): void {
  if (held !== null) held.left = true;
}

export function settleActivation(): Promise<boolean> {
  if (held === null || !live(held)) return Promise.resolve(false);

  recovering ??= recover(held).finally(() => {
    recovering = null;
  });

  return recovering;
}
