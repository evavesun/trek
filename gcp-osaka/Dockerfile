# Reuse the tested, platform-independent frontend. Build only the final AMD64
# runtime for Compute Engine; no TypeScript build runs on the 1 GiB VM.
ARG FRONTEND_IMAGE=trek-osaka:5.1.0-osaka.6
FROM --platform=$BUILDPLATFORM ${FRONTEND_IMAGE} AS frontend

FROM mauriceboe/trek:5.1.0
COPY --from=frontend --chown=node:node /app/server/public/ /app/server/public/
COPY --from=frontend --chown=node:node /app/server/VERSION /app/server/VERSION
