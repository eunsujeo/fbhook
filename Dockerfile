FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY gradlew settings.gradle.kts build.gradle.kts ./
COPY gradle gradle
RUN ./gradlew --no-daemon --version
COPY src src
RUN ./gradlew --no-daemon installDist

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 1001 appuser && mkdir /data && chown appuser /data
COPY --from=build /app/build/install/fbhook /app
USER appuser
ENV PORT=8080 DB_PATH=/data/fbhook.db
EXPOSE 8080
CMD ["bin/fbhook"]
