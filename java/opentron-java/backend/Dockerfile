FROM maven:3.9-eclipse-temurin-21 AS builder

WORKDIR /build

COPY java/opentron-java/pom.xml ./pom.xml
COPY java/opentron-java/cli ./cli
COPY java/opentron-java/gateway-client ./gateway-client
COPY java/opentron-java/cjae-spring-boot-starter ./cjae-spring-boot-starter
COPY java/opentron-java/backend ./backend

RUN mvn -pl backend -am clean package -DskipTests \
    -Dmaven.javadoc.skip=true \
    -q

# Runtime stage
FROM eclipse-temurin:21-jre-alpine

WORKDIR /app

# Copy built jar
COPY --from=builder /build/backend/target/opentron-java-backend-0.1.0-exec.jar app.jar

# Expose the Spring Boot application port
EXPOSE 8000

# Run with standard GC settings
ENTRYPOINT [ \
  "java", \
  "-XX:+UseG1GC", \
  "-XX:MaxGCPauseMillis=200", \
  "-XX:+ParallelRefProcEnabled", \
  "-Djdk.virtualThreadScheduler.parallelism=4", \
  "-jar", \
  "app.jar" \
]
