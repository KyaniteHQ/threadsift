import { topicItemsPath } from "../base/address.ts";
import { topicLinkLabel } from "../base/text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";

export function TopicLink({
  name,
  topicKey,
  className = "rd-topic",
}: Readonly<{ name: string; topicKey: string; className?: string }>) {
  return (
    <InternalLink
      className={className}
      to={topicItemsPath(topicKey)}
      aria-label={topicLinkLabel(name)}
    >
      <bdi dir="auto">{name}</bdi>
    </InternalLink>
  );
}
