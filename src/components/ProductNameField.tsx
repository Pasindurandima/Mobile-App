import React from 'react';
import { formatQty, ProductStock } from '../lib/inventory';
import { formatMoney } from '../lib/money';
import { priceFor, ProductKind, suggestProducts } from '../lib/products';
import type { Product } from '../lib/types';
import { SuggestField } from './SuggestField';

/** Product name input with suggestions from the catalog. */
export function ProductNameField({ value, products, stock, kind, currency, onChangeText, onSelect }: {
  stock?: Map<string, ProductStock>; value: string; products: Product[]; kind: ProductKind; currency: string; onChangeText: (v: string) => void; onSelect: (p: Product) => void;
}) {
  const found = suggestProducts(products, value);
  return (
    <SuggestField label="Product name" icon="cube-outline" placeholder="Start typing a name" value={value} onChangeText={onChangeText}
      suggestions={found.map((p) => {
        const price = priceFor(p, kind);
        const s = stock?.get(p.product_name.trim().toLowerCase());
        return { key: p.id, label: p.product_name, note: s ? `${formatQty(s.in_stock)} in stock` : p.unit, right: price === null ? 'No price' : formatMoney(price, currency) };
      })}
      onSelect={(key) => { const p = found.find((x) => x.id === key); if (p) onSelect(p); }} />
  );
}
