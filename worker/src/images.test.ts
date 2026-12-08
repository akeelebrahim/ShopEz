import { describe, expect, it } from 'vitest';
import { chooseImageUrl, parseSrcset, pickFromSrcset, safeImageUrl } from './images.ts';

const PAGE = 'https://shop.example.bh/groceries?page=2';

describe('safeImageUrl', () => {
  it('resolves relative and protocol-relative addresses', () => {
    expect(safeImageUrl('/img/milk.png', PAGE)).toBe('https://shop.example.bh/img/milk.png');
    expect(safeImageUrl('//cdn.example.bh/a.jpg', PAGE)).toBe('https://cdn.example.bh/a.jpg');
  });

  it('keeps a signed CDN query string exactly as given', () => {
    const signed = 'https://cdn.example.bh/a.jpg?w=400&sig=a/b+c%3D&h=300';
    expect(safeImageUrl(signed, PAGE)).toBe(signed);
  });

  it('refuses inline, script and credential-bearing addresses', () => {
    expect(safeImageUrl('data:image/gif;base64,R0lGODlhAQABAAAAACw=', PAGE)).toBeNull();
    expect(safeImageUrl('javascript:alert(1)', PAGE)).toBeNull();
    expect(safeImageUrl('https://user:pw@cdn.example.bh/a.jpg', PAGE)).toBeNull();
    expect(safeImageUrl('ftp://cdn.example.bh/a.jpg', PAGE)).toBeNull();
    expect(safeImageUrl('', PAGE)).toBeNull();
  });

  it('refuses a placeholder file but keeps a product whose name merely starts like one', () => {
    expect(safeImageUrl('/static/placeholder.png', PAGE)).toBeNull();
    expect(safeImageUrl('/static/blank-1.gif', PAGE)).toBeNull();
    expect(safeImageUrl('/static/pixel-art-poster.jpg', PAGE)).not.toBeNull();
  });
});

describe('parseSrcset / pickFromSrcset', () => {
  it('reads width descriptors and keeps commas that are part of a URL', () => {
    const entries = parseSrcset('https://c.example.bh/w_300,h_300/a.jpg 300w, https://c.example.bh/w_800,h_800/a.jpg 800w');
    expect(entries.map((e) => e.width)).toEqual([300, 800]);
    expect(entries[0]?.url).toBe('https://c.example.bh/w_300,h_300/a.jpg');
  });

  it('splits a comma that follows a descriptor directly', () => {
    expect(parseSrcset('a.jpg 1x,b.jpg 2x').map((e) => e.url)).toEqual(['a.jpg', 'b.jpg']);
  });

  it('prefers the largest image up to a sensible size', () => {
    expect(pickFromSrcset('s.jpg 320w, m.jpg 800w, xl.jpg 3200w')).toBe('m.jpg');
  });

  it('falls back to the smallest when every entry is oversized', () => {
    expect(pickFromSrcset('big.jpg 4000w, huge.jpg 6000w')).toBe('big.jpg');
  });

  it('returns null for an empty value', () => {
    expect(pickFromSrcset('   ')).toBeNull();
  });
});

describe('chooseImageUrl', () => {
  it('skips a data: placeholder and takes the lazy-load address behind it', () => {
    const url = chooseImageUrl(
      [
        { kind: 'src', value: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' },
        { kind: 'src', value: '/img/real.jpg' },
      ],
      PAGE
    );
    expect(url).toBe('https://shop.example.bh/img/real.jpg');
  });

  it('uses a srcset, a background-image and a noscript copy', () => {
    expect(chooseImageUrl([{ kind: 'srcset', value: 'a.jpg 400w, b.jpg 800w' }], PAGE)).toBe(
      'https://shop.example.bh/b.jpg'
    );
    expect(chooseImageUrl([{ kind: 'style', value: "background-image: url('/bg/p.jpg'); color: red" }], PAGE)).toBe(
      'https://shop.example.bh/bg/p.jpg'
    );
    expect(chooseImageUrl([{ kind: 'html', value: '<img class="x" src="/ns/p.jpg">' }], PAGE)).toBe(
      'https://shop.example.bh/ns/p.jpg'
    );
  });

  it('returns null when nothing is usable', () => {
    expect(chooseImageUrl([], PAGE)).toBeNull();
    expect(chooseImageUrl([{ kind: 'src', value: 'data:,' }], PAGE)).toBeNull();
  });
});
