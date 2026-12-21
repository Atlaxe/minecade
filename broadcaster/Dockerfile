# syntax=docker/dockerfile:1
# The friends broadcast: MCXboxBroadcast's standalone build, which shows the lobby in its account's
# friends' Friends tab and relays their joins to it. To update, change the build number in the URL
# and the checksum (sha256 of the release's MCXboxBroadcastStandalone.jar) together.
FROM eclipse-temurin:21-jre
ADD --checksum=sha256:a84afe8d8fab85bf5d7ff9ae715f27d6b12f49e5086b99c1716631279088388d \
    https://github.com/MCXboxBroadcast/Broadcaster/releases/download/167/MCXboxBroadcastStandalone.jar \
    /app/broadcast.jar
COPY entrypoint.sh /app/entrypoint.sh
WORKDIR /data
ENTRYPOINT ["bash", "/app/entrypoint.sh"]
