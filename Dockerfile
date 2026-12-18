FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json* ./
RUN pnpm install
COPY . .
RUN pnpm run build
ENV NODE_ENV=production
EXPOSE 4000
# db push creates/updates tables from the Prisma schema; SEED=true loads demo data (idempotent)
CMD ["sh", "-c", "npx prisma db push --skip-generate && if [ \"$SEED\" = \"true\" ]; then npx tsx prisma/seed.ts; fi && node dist/server.js"]
