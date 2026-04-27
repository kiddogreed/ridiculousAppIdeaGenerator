FROM mcr.microsoft.com/playwright:v1.44.0-jammy

WORKDIR /app

# Copy package files and install dependencies
COPY package.json ./
RUN npm install

# Install Playwright's Chromium browser
RUN npx playwright install chromium

# Copy app source
COPY server.js ./

EXPOSE 3001

CMD ["node", "server.js"]
