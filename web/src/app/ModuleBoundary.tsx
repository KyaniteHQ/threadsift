import { Component } from "react";
import type { ReactNode } from "react";

import { ModuleUnavailable, reloadPage } from "../base/module-unavailable.ts";
import { screenTitle } from "../frame/screens.ts";
import { PageNotLoaded } from "../frame/Unreachable.tsx";

interface BoundaryState {
  readonly error: Error | null;
  readonly path: string | null;
}

interface BoundaryProps {
  readonly path: string;
  readonly children: ReactNode;
}

export class ModuleBoundary extends Component<BoundaryProps, BoundaryState> {
  static getDerivedStateFromError(error: Readonly<Error>): Pick<BoundaryState, "error"> {
    return { error };
  }

  static getDerivedStateFromProps(
    { path }: BoundaryProps,
    state: BoundaryState,
  ): BoundaryState | null {
    return path === state.path ? null : { error: null, path };
  }

  override state: BoundaryState = { error: null, path: null };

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
