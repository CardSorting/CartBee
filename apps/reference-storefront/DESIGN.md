# Reference client presentation

This is an operator-style integration demonstration, not a CartBee storefront
identity. Keep native form controls, a compact connection form, API-driven product
rows, and a plainly labeled unpaid-order confirmation. It intentionally has no
hero imagery, dashboard chrome, theme system, or product-specific template.

- System sans-serif; dark green text on a light neutral canvas.
- One green action color, visible amber keyboard focus, red error text.
- Maximum content width 58rem; two-column connection form on wider screens,
  one column below 620px.
- Product rows collapse from details/variant/action columns to a single column.
- Live status messages; explicit loading, empty, error and completed states.
- Render untrusted product text with `textContent`, never HTML.
- Do not calculate commerce totals in presentation code.