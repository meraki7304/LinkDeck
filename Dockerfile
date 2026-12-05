# Navesa 零第三方依赖，标准库即可运行，无需 pip install
FROM python:3.13-slim

WORKDIR /app

COPY app.py .
COPY static/ static/

# 容器内必须监听 0.0.0.0 端口映射才能生效；无浏览器可打开
ENV NAVESA_HOST=0.0.0.0 \
    NAVESA_NO_BROWSER=1 \
    PYTHONUNBUFFERED=1

EXPOSE 8765
VOLUME /app/data

CMD ["python", "app.py"]
