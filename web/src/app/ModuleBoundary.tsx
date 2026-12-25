import { Component } from "react";
import type { ReactNode } from "react";

import { ModuleUnavailable, reloadPage } from "../base/module-unavailable.ts";
import { screenTitle } from "../frame/screens.ts";
import { PageNotLoaded } from "../frame/Unreachable.tsx";

interface BoundaryState {
  readonly error: Error | null;
}

export class ModuleBoundary extends Component<Readonly<{ children: ReactNode }>, BoundaryState> {
  static getDerivedStateFromError(error: Readonly<Error>): BoundaryState {
    return { error };
  }

  override state: BoundaryState = { error: null };

  override render(): ReactNode {
    const { error } = this.state;

    if (error === null) return this.props.children;

    if (!(error instanceof ModuleUnavailable)) throw error;

    return (
      <>
        <title>{screenTitle("unreachable")}</title>
        <PageNotLoaded retry={reloadPage} />
      </>
    );
  }
}
