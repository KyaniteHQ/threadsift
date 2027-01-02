import { QueryObserver } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";

import { itemIdOf } from "../../../src/core/contract/item-path.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pathOf } from "../base/address.ts";
import type { Route } from "../base/routing.ts";
import { useLibraryStore } from "./library-store.ts";
import { detailQuery } from "./queries.ts";

type Ahead = Readonly<Pick<Route, "now" | "openId" | "visit" | "watch">>;

function useReadAtPress({ now, watch }: Ahead): void {
  const { client, noteWrites } = useLibraryStore();

  useLayoutEffect(() => {
    let asked: number | null = null;
    let release: () => void = NOTHING;

    const ask = (): void => {
      const id = itemIdOf(pathOf(now().address));

      if (id === asked) return;

      release();
      asked = id;
      release =
        id === null
          ? NOTHING
          : new QueryObserver(client, detailQuery(id, noteWrites.quiet)).subscribe(NOTHING);
    };

    ask();

    const stop = watch(ask);

    return () => {
      stop();
      release();
    };
  }, [client, noteWrites, now, watch]);
}

function useEffectsDuringTransition({ openId, visit }: Ahead): void {
  const [, flushEffects] = useState(visit);

  useLayoutEffect(() => {
    if (openId === null) return NOTHING;

    const frame = requestAnimationFrame(() => {
      flushEffects(visit);
    });

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [openId, visit]);
}

export function DetailAhead({ route }: Readonly<{ route: Ahead }>) {
  useReadAtPress(route);
  useEffectsDuringTransition(route);

  return null;
}
