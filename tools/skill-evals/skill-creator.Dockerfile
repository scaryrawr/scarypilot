FROM node:24-bookworm@sha256:e4f49ad0dd127a272ed5999706cfe7ce502759c27bae6eb4d9e18e748368ea21
RUN npm install --global @github/copilot@1.0.130-9 && npm cache clean --force
WORKDIR /work
USER node
ENTRYPOINT []
CMD ["sleep", "infinity"]
