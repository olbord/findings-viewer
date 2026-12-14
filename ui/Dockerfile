# Static files, no build step. Runs as the unprivileged nginx user.
FROM docker.io/nginxinc/nginx-unprivileged:stable-alpine

# Expose Docker's DNS server to the config template as ${NGINX_LOCAL_RESOLVERS}
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1

COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY public/ /usr/share/nginx/html/
