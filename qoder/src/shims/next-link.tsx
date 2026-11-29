import React, { type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { navigateTo } from './next-navigation';

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string | { pathname?: string; query?: Record<string, string> };
  replace?: boolean;
  scroll?: boolean;
  prefetch?: boolean;
}

function resolveHref(href: LinkProps['href']): string {
  if (typeof href === 'string') return href;
  const pathname = href.pathname ?? '/';
  const qs = href.query ? new URLSearchParams(href.query).toString() : '';
  return qs ? `${pathname}?${qs}` : pathname;
}

const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { href, replace, scroll, prefetch: _prefetch, onClick, target, ...rest },
  ref,
) {
  const url = resolveHref(href);
  function handleClick(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (target && target !== '_self') return;
    if (/^(?:https?:|mailto:|tel:|blob:|data:)/i.test(url)) return;
    if (rest.download !== undefined) return;
    e.preventDefault();
    navigateTo(url, { replace, scroll });
  }
  return <a ref={ref} href={url} target={target} onClick={handleClick} {...rest} />;
});

export default Link;
