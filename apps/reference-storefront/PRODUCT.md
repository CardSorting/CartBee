# CartBee reference client

## Purpose

This deliberately simple client proves the user's “bring your frontend” requirement.
It is not the CartBee storefront convention or a theme. The only commerce dependency
is `@cartbee/sdk`; it neither imports server internals nor performs price calculations.

## Audience and workflow

A developer evaluating the headless engine connects to an API with a public key,
retrieves products, chooses a variant, creates a cart, begins checkout, and places
an unpaid order. The page explicitly labels the unpaid-order limitation.

## Constraints

Framework-free HTML and TypeScript, keyboard-operable native controls, no invented
catalog or marketing claims. Product content comes from the API. An operator must
create products and inventory first. No private credentials may be entered here.