FROM node:22-alpine
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
EXPOSE 3001
#EXPOSE 3001 9229 
CMD ["node", "index.js"]
#CMD ["node", "--inspect=0.0.0.0:9229", "index.js"]
