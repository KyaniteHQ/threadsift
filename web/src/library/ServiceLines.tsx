import type { ServiceTrouble } from "../../../src/core/contract/waiting-contract.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { serviceLineOf } from "./service-text.ts";

export function ServiceLines({ services }: Readonly<{ services: ReadonlyArray<ServiceTrouble> }>) {
  if (services.length === 0) return null;

  return (
    <div className="services">
      {services.map((trouble) => {
        const { text, to, label } = serviceLineOf(trouble);

        return (
          <p key={trouble.service}>
            {text}{" "}
            <InternalLink className="services-link" to={to}>
              {label}
            </InternalLink>
          </p>
        );
      })}
    </div>
  );
}
