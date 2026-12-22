This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## SQL product data

The product API runs in Python and reads from the SQL Server view
`v_actual_garment` (`cutno`, `style`, `color`, `total_balance`, and
`total_balance_amt`). Product prices are read from the printed price on each
product image using Windows OCR; the SQL totals are not treated as sale prices.
Configure `DB_SERVER`, `DB_DATABASE`, `DB_USERNAME` (or `DB_USER`),
`DB_PASSWORD`, and optionally `DB_PORT` in `backend/.env` or the project
`.env.local`. For Windows authentication, set `DB_TRUSTED_CONNECTION=yes`.

Install the Python dependencies and start the API in a separate terminal:

```powershell
py -3.12 -m pip install -r backend/requirements.txt
py -3.12 backend/api.py
```

The Next.js app proxies `/api/wf10` and `/api/photo-prices` to this Python
service on port `8000`. Photo prices are OCR'd in the background and cached by
image file version, so new or changed product photos are read again.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
