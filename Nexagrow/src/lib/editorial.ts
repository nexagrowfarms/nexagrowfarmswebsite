import type { Kind, Role } from './roles';

export interface Entry {
  id: string;
  title: string;
  body: string;
  image?: string;
  instagram?: string;
  kind: Kind;
  state: 'pending' | 'approved' | 'removed';
  reviewer?: Role;
  author: string;
  updatedAt: string;
}

export function instagramEmbed(input: string) {
  const match = /^https:\/\/(?:www\.)?instagram\.com\/(reel|p|tv)\/([\w-]{3,80})\/?(?:\?[^\s]*)?$/i.exec(input.trim());
  return match ? 'https://www.instagram.com/' + match[1].toLowerCase() + '/' + match[2] + '/' : '';
}
