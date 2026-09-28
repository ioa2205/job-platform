import { Fragment, type ReactNode } from "react";

/**
 * Renders a translated message that marks parts with tags, for example
 * "Already have an account? <link>Log in</link>". Each tag maps to a renderer for its text, so links
 * and emphasis stay inside the sentence, in whatever word order the language needs. Tags do not nest.
 */
export function rich(message: string, tags: Readonly<Record<string, (chunk: string) => ReactNode>>): ReactNode {
  const parts: ReactNode[] = [];
  const pattern = /<(\w+)>(.*?)<\/\1>/g;
  let last = 0;
  for (const match of message.matchAll(pattern)) {
    const [whole, tag, chunk] = match;
    if (match.index > last) parts.push(message.slice(last, match.index));
    const render = tags[tag!];
    parts.push(<Fragment key={match.index}>{render ? render(chunk!) : chunk}</Fragment>);
    last = match.index + whole.length;
  }
  if (last < message.length) parts.push(message.slice(last));
  return parts;
}
