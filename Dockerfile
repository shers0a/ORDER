# 1. Build the web app
FROM node:lts-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npx tsc -b && npx vite build --outDir /out/wwwroot --emptyOutDir

# 2. Build the API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY src/Order.Api/Order.Api.csproj src/Order.Api/
RUN dotnet restore src/Order.Api/Order.Api.csproj
COPY src/Order.Api/ src/Order.Api/
RUN dotnet publish src/Order.Api/Order.Api.csproj -c Release -o /out --no-restore

# 3. Run: one process serves the API and the web app
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /out ./
COPY --from=web /out/wwwroot ./wwwroot
RUN mkdir /data && chown "$APP_UID" /data
USER $APP_UID
# Inside the container listen on all interfaces; docker-compose publishes the port on 127.0.0.1 only.
ENV Urls=http://0.0.0.0:8080 \
    Order__DataDir=/data
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["dotnet", "Order.Api.dll"]
