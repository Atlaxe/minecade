# The join handshake's front (front.conf.tmpl says why it exists).
FROM nginx:1.27-alpine
RUN apk add --no-cache openssl
COPY front.conf.tmpl /etc/nginx/front.conf.tmpl
COPY entrypoint.sh /entrypoint.sh
ENTRYPOINT ["sh", "/entrypoint.sh"]
