# Official Node.js LTS Runtime
FROM node:20-alpine

# Set working directory inside docker container
WORKDIR /usr/src/app

# Copy package requirements and install dependencies
COPY package*.json ./
RUN npm install --only=production

# Copy all application source code
COPY . .

# Expose port 5000
EXPOSE 5000

# Start server
CMD [ "npm", "start" ]
