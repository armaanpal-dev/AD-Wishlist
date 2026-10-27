FROM node:22-alpine
RUN apk add --no-cache openssl

EXPOSE 3000

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json* ./

# 1. Install ALL dependencies so that Vite and build tools are available
RUN npm ci

COPY . .

# 2. Build the production build and generate Prisma Client
RUN npm run build
RUN npx prisma generate

# 3. Clean up node_modules and re-install ONLY production dependencies to keep the image slim
RUN npm prune --omit=dev && npm cache clean --force

# 4. Re-run prisma generate inside the pruned node_modules
RUN npx prisma generate

CMD ["node", "scripts/start-services.mjs", "--migrate"]
