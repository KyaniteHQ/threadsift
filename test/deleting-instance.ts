import { DELETE_BOUND_MS } from "../src/core/contract/guarded-delete-contract.ts";
import type { GuardedDeleteRequest } from "../src/core/contract/guarded-delete-contract.ts";
import type { Item } from "../src/core/contract/item-wire.ts";
import type { DeleteAnswer } from "../web/src/deletion.ts";
import { itemOf } from "./list-fixtures.ts";

const signInOf = (number: number): string => `sign-in-${String(number)}`;

const placeOf = (library: number, id: number): string => `${String(library)}/${String(id)}`;

export class DeletingInstance {
  now = 1_000_000;
  oldRelease = false;
  revision = 0;
  library = 0;
  cookie = signInOf(0);
  private signIns = 1;
  private readonly live = new Set([this.cookie]);
  private readonly deleted = new Set<string>();

  holds(library: number, id: number): boolean {
    return !this.deleted.has(placeOf(library, id));
  }

  item(id: number): Item {
    return { ...itemOf(id, 1), revision: this.revision };
  }

  remove(id: number): void {
    this.deleted.add(placeOf(this.library, id));
  }

  signIn(): void {
    this.cookie = signInOf(this.signIns);
    this.signIns += 1;
    this.live.add(this.cookie);
  }

  signOut(): void {
    this.live.delete(this.cookie);
  }

  replaceLibrary(): void {
    this.library += 1;
    this.revision = 0;
  }

  answer(
    sent: Readonly<{ library: number; id: number; cookie: string; request: GuardedDeleteRequest }>,
    deletes: () => void,
  ): DeleteAnswer {
    const { library, id, cookie, request } = sent;

    if (this.oldRelease) return { kind: "no-route" };

    if (cookie !== request.signIn) return { kind: "signed-in-again" };

    if (library !== this.library) return { kind: "library-changed" };

    if (!this.live.has(cookie)) return { kind: "signed-out" };

    if (!this.holds(library, id)) return { kind: "gone" };

    if (request.itemRevision !== this.revision) return { kind: "changed", item: this.item(id) };

    if (this.now > request.notAfter) return { kind: "too-late", item: this.item(id) };

    if (request.notAfter > this.now + DELETE_BOUND_MS) return { kind: "refused" };

    this.remove(id);
    deletes();

    return { kind: "gone" };
  }
}
