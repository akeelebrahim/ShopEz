import { describe, expect, it } from 'vitest';
import { parseBhd } from '../../src/lib/money.ts';
import { rowsFromJsonTexts, rowsFromJsonValue } from './structured.ts';

const strict = { assumeBhd: false };

describe('rowsFromJsonValue: schema.org JSON-LD', () => {
  it('reads a Product with a BHD offer', () => {
    const rows = rowsFromJsonValue(
      {
        '@type': 'Product',
        name: 'Fresh Milk 1L',
        sku: 'SKU-1',
        image: ['https://cdn.example.bh/milk.jpg'],
        offers: {
          '@type': 'Offer',
          price: '0.650',
          priceCurrency: 'BHD',
          url: 'https://shop.example.bh/p/milk',
          availability: 'https://schema.org/InStock',
        },
      },
      strict
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.price).toBe('BHD 0.650');
    expect(parseBhd(rows[0]?.price).ok).toBe(true);
    expect(rows[0]?.link).toBe('https://shop.example.bh/p/milk');
    expect(rows[0]?.sourceProductId).toBe('SKU-1');
    expect(rows[0]?.availability).toBe('in stock');
    expect(rows[0]?.imageCandidates[0]?.value).toBe('https://cdn.example.bh/milk.jpg');
  });

  it('finds products inside an ItemList and an @graph', () => {
    const rows = rowsFromJsonValue(
      {
        '@graph': [
          { '@type': 'WebSite', name: 'Shop' },
          {
            '@type': 'ItemList',
            itemListElement: [
              { item: { name: 'A', url: '/a', offers: { price: 1, priceCurrency: 'BHD' } } },
              { item: { name: 'B', url: '/b', offers: { price: 2, priceCurrency: 'BHD' } } },
            ],
          },
        ],
      },
      strict
    );
    expect(rows.map((r) => r.name)).toEqual(['A', 'B']);
  });

  it('keeps a price range as a range so it is rejected later, not guessed', () => {
    const [row] = rowsFromJsonValue(
      { name: 'Flour', url: '/f', offers: { '@type': 'AggregateOffer', lowPrice: '1.500', highPrice: '2.000', priceCurrency: 'BHD' } },
      strict
    );
    expect(row).toBeDefined();
    expect(parseBhd(row?.price)).toMatchObject({ ok: false, reason: 'multiple-amounts' });
  });

  it('keeps differing offers apart as a range', () => {
    const [row] = rowsFromJsonValue(
      {
        name: 'Rice',
        url: '/r',
        offers: [
          { price: '1.000', priceCurrency: 'BHD' },
          { price: '2.000', priceCurrency: 'BHD' },
        ],
      },
      strict
    );
    expect(parseBhd(row?.price).ok).toBe(false);
  });
});

describe('rowsFromJsonValue: never inventing a price', () => {
  it('skips a bare number with no currency, which may be minor units', () => {
    expect(rowsFromJsonValue({ name: 'Mystery', url: '/m', price: 6500 }, strict)).toEqual([]);
  });

  it('reads that number as dinars only when the source is configured for it', () => {
    const [row] = rowsFromJsonValue({ name: 'Dates', url: '/d', price: 1.25 }, { assumeBhd: true });
    expect(parseBhd(row?.price)).toMatchObject({ ok: true, value: { fils: 1250 } });
  });

  it('passes a foreign currency through so the strict parser rejects it', () => {
    const [row] = rowsFromJsonValue({ name: 'Oil', url: '/o', price: '25.000', currency: 'SAR' }, strict);
    expect(parseBhd(row?.price)).toMatchObject({ ok: false, reason: 'unsupported-currency' });
  });

  it('lets a price string that names its own currency be judged by the parser', () => {
    const [row] = rowsFromJsonValue({ name: 'Tea', url: '/t', price: 'BD 0.900' }, strict);
    expect(parseBhd(row?.price)).toMatchObject({ ok: true, value: { fils: 900 } });
  });

  it('does not treat an object without a name or without a price as a product', () => {
    expect(rowsFromJsonValue({ price: 1, currency: 'BHD' }, strict)).toEqual([]);
    expect(rowsFromJsonValue({ name: 'Category', url: '/c' }, strict)).toEqual([]);
  });

  it('leaves the link empty when the data has none', () => {
    const [row] = rowsFromJsonValue({ name: 'No Link', price: '1.000', currency: 'BHD' }, strict);
    expect(row?.link).toBeNull();
  });
});

describe('rowsFromJsonValue: app state shapes', () => {
  it('reads nested price objects, arabic names and boolean availability', () => {
    const [row] = rowsFromJsonValue(
      {
        props: {
          products: [
            {
              title: 'Honey',
              name_ar: 'عسل',
              price: { amount: '3.500', currency: 'BHD' },
              permalink: '/p/honey',
              images: [{ url: '/i/honey.jpg' }],
              inStock: false,
              id: 77,
            },
          ],
        },
      },
      strict
    );
    expect(row).toMatchObject({
      name: 'Honey',
      nameAr: 'عسل',
      price: 'BHD 3.500',
      link: '/p/honey',
      availability: 'out of stock',
      sourceProductId: '77',
    });
    expect(row?.imageCandidates[0]?.value).toBe('/i/honey.jpg');
  });

  it('does not descend into a product to report its variants as more products', () => {
    const rows = rowsFromJsonValue(
      { name: 'Shirt', url: '/s', price: '5.000', currency: 'BHD', variants: [{ name: 'Shirt S', price: '5.000', currency: 'BHD', url: '/s?s' }] },
      strict
    );
    expect(rows).toHaveLength(1);
  });

  it('survives very deep and very wide input within its bounds', () => {
    let deep: unknown = { name: 'Deep', url: '/d', price: '1.000', currency: 'BHD' };
    for (let i = 0; i < 100; i++) deep = { child: deep };
    expect(rowsFromJsonValue(deep, strict)).toEqual([]);
    const wide = Array.from({ length: 5000 }, (_, i) => ({ name: `P${i}`, url: `/p/${i}`, price: '1.000', currency: 'BHD' }));
    expect(rowsFromJsonValue(wide, strict).length).toBeLessThanOrEqual(2000);
  });
});

describe('rowsFromJsonTexts', () => {
  it('skips text that is not JSON and keeps reading the rest', () => {
    const rows = rowsFromJsonTexts(
      ['{not json', JSON.stringify({ name: 'OK', url: '/ok', price: '1.000', currency: 'BHD' })],
      strict
    );
    expect(rows.map((r) => r.name)).toEqual(['OK']);
  });
});
