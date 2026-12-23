# Use a specific Java LTS base image tag
FROM eclipse-temurin:17.0.14_7-jdk

# Define Fuseki version (optionally pass --build-arg FUSEKI_SHA512=<hex> to pin checksum offline)
ENV FUSEKI_VERSION=5.5.0
ARG FUSEKI_SHA512=""

# Install wget and unzip
RUN apt-get update && apt-get install -y --no-install-recommends wget ca-certificates && rm -rf /var/lib/apt/lists/*

# Create Fuseki home directory
RUN mkdir -p /opt/fuseki

# Download, verify SHA-512 checksum, and extract Fuseki
WORKDIR /tmp
RUN set -eux; \
    TARBALL="apache-jena-fuseki-${FUSEKI_VERSION}.tar.gz"; \
    BASE_URL="https://archive.apache.org/dist/jena/binaries"; \
    wget -q "${BASE_URL}/${TARBALL}"; \
    if [ -n "${FUSEKI_SHA512}" ]; then \
        echo "${FUSEKI_SHA512}  ${TARBALL}" | sha512sum -c -; \
    else \
        wget -q "${BASE_URL}/${TARBALL}.sha512"; \
        EXPECTED_SHA="$(awk '{print $1}' "${TARBALL}.sha512")"; \
        echo "${EXPECTED_SHA}  ${TARBALL}" | sha512sum -c -; \
    fi; \
    tar -xzf "${TARBALL}"; \
    cp -r "apache-jena-fuseki-${FUSEKI_VERSION}"/* /opt/fuseki/; \
    rm -rf "apache-jena-fuseki-${FUSEKI_VERSION}"* ; \
    chmod 755 /opt/fuseki/fuseki-server

# Create a non-root user with a specific UID
RUN useradd -u 1001 -m -s /bin/bash fuseki

# Create required directories with least-privilege permissions owned by fuseki
RUN mkdir -p /opt/fuseki/databases /opt/fuseki/configuration && \
    chown -R fuseki:fuseki /opt/fuseki && \
    chmod 750 /opt/fuseki/configuration /opt/fuseki/databases

# Copy config files
COPY --chown=fuseki:fuseki shiro.ini /opt/fuseki/shiro.ini
COPY --chown=fuseki:fuseki config.ttl /opt/fuseki/config.ttl
RUN chmod 644 /opt/fuseki/shiro.ini /opt/fuseki/config.ttl

# Expose HTTP port
EXPOSE 3030

# Switch to non-root user
USER fuseki

# Set default command
CMD ["/opt/fuseki/fuseki-server", "--config=/opt/fuseki/config.ttl"]
