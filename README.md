# UKDA — clothing store

Full-stack e-commerce storefront for the UKDA clothing brand.

## Features

- Home page with collections, bestsellers, size guide and brand story
- Shop with category filters, search and sorting
- Product page with size selection, quantity, related products
- Bag + checkout (COD or UPI), server-side price calculation, order ID
- Admin panel: orders list with status (New → Confirmed → Packed → Shipped → Delivered / Cancelled),
  product price / MRP / stock / active edit, add product, delete product
- Dark mode, language switcher (Google Translate), mobile-first layout

## Run locally

```bash
npm install
npm start
```

Open http://localhost:3000 — admin panel at http://localhost:3000/admin.html
(admin password: `ADMIN_PASSWORD` from `.env`, default `ukda-admin`).

**No database needed for local testing**: if `MONGO_URI` is empty, the store uses
`data/db.json` (file store) and seeds the 15 products from `data/products.json`.

## Production (Render + MongoDB Atlas)

1. Create a MongoDB Atlas cluster (free M0 is enough), get the connection string.
2. On Render: New Web Service → connect the repo → Build `npm install`, Start `npm start`.
3. Environment variables: `MONGO_URI`, `ADMIN_PASSWORD` (and `PORT` is set by Render).
4. On first boot the products are seeded automatically into the `products` collection.

## Replacing placeholder images

Every product image is an SVG placeholder in `public/img/<slug>.svg`.
Drop real photos (JPG/WebP) into `public/img/` and update the product's `image`
field from the admin panel (e.g. `img/oversized-cotton-tee.jpg`).

## API

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/products?category=&q=&sort=` | list active products |
| GET | `/api/products/:slug` | one product |
| GET | `/api/categories` | category names |
| POST | `/api/orders` | place an order (prices recomputed on the server) |
| POST | `/api/admin/login` | admin password → token |
| GET | `/api/admin/orders` | all orders |
| PATCH | `/api/admin/orders/:id` | update status |
| GET/POST/PATCH/DELETE | `/api/admin/products` | product management |

## Shipping rule

Free above ₹999, otherwise ₹79 — set in `index.js` (`FREE_SHIP_ABOVE`, `SHIPPING_FEE`).
