import type { ReactNode } from 'react';
import { resolveMediaUrl } from '../api';

const TOKEN_REGEX =
  /```([\s\S]*?)```|`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|:([a-z0-9_]{2,20}):|(https?:\/\/[^\s<]+)|(@[a-zA-Z0-9_]+)/g;

function renderInline(text: string, customEmojis: Record<string, string>, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_REGEX.lastIndex = 0;
  let index = 0;

  while ((match = TOKEN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const key = `${keyPrefix}-${index++}`;
    const [full, codeBlock, inlineCode, bold, strike, italic, emojiName, url, mention] = match;

    if (codeBlock !== undefined) {
      nodes.push(
        <pre key={key} className="md-code-block">
          <code>{codeBlock.replace(/^\n+|\n+$/g, '')}</code>
        </pre>,
      );
    } else if (inlineCode !== undefined) {
      nodes.push(
        <code key={key} className="md-code">
          {inlineCode}
        </code>,
      );
    } else if (bold !== undefined) {
      nodes.push(<strong key={key}>{bold}</strong>);
    } else if (strike !== undefined) {
      nodes.push(<s key={key}>{strike}</s>);
    } else if (italic !== undefined) {
      nodes.push(<em key={key}>{italic}</em>);
    } else if (emojiName !== undefined) {
      const urlForEmoji = resolveMediaUrl(customEmojis[emojiName]);
      if (urlForEmoji) {
        nodes.push(<img key={key} className="custom-emoji" src={urlForEmoji} alt={`:${emojiName}:`} draggable={false} />);
      } else {
        nodes.push(full);
      }
    } else if (url !== undefined) {
      nodes.push(
        <a key={key} href={url} target="_blank" rel="noopener noreferrer" className="md-link">
          {url}
        </a>,
      );
    } else if (mention !== undefined) {
      nodes.push(
        <span key={key} className="md-mention">
          {mention}
        </span>,
      );
    } else {
      nodes.push(full);
    }
    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

const EMOJI_SEQUENCE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
const CUSTOM_EMOJI_TOKEN = /:([a-z0-9_]{2,20}):/g;

export function isJumboEmoji(content: string, customEmojis: Record<string, string>): boolean {
  let customCount = 0;
  const withoutCustom = content.replace(CUSTOM_EMOJI_TOKEN, (full, name: string) => {
    if (customEmojis[name]) {
      customCount += 1;
      return '';
    }
    return full;
  });
  if (customCount > 3) return false;
  const matches = withoutCustom.match(EMOJI_SEQUENCE) ?? [];
  const count = customCount + matches.length;
  if (count < 1 || count > 3) return false;
  const rest = withoutCustom.replace(EMOJI_SEQUENCE, '').replace(/[\s\uFE0F\u200D]/g, '');
  return rest.length === 0;
}

type RichTextProps = {
  content: string;
  customEmojis?: Record<string, string>;
  className?: string;
};

export function RichText({ content, customEmojis = {}, className = '' }: RichTextProps) {
  const jumbo = isJumboEmoji(content, customEmojis);
  return (
    <div className={`rich-text ${jumbo ? 'jumbo' : ''} ${className}`.trim()}>
      {renderInline(content, customEmojis, 'rt')}
    </div>
  );
}
