#!/bin/bash
set -e

# fireblocks-learning/k8s/deploy.sh 와 같은 패턴 — 대상만 bank-webhook 하나
NAMESPACE="poc"
ECR_REGISTRY="738095763664.dkr.ecr.ap-northeast-2.amazonaws.com"
ECR_REPO="poc/bank-webhook"
IMAGE_TAG="${1:-latest}"
PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "=== bank-webhook 배포 시작 (tag: ${IMAGE_TAG}) ==="

echo "[1/4] ECR 로그인..."
aws ecr get-login-password --region ap-northeast-2 | docker login --username AWS --password-stdin ${ECR_REGISTRY}

# 저장소가 없으면 생성 (최초 1회)
aws ecr describe-repositories --repository-names ${ECR_REPO} --region ap-northeast-2 >/dev/null 2>&1 \
  || aws ecr create-repository --repository-name ${ECR_REPO} --region ap-northeast-2 >/dev/null

echo "[2/4] Docker 이미지 빌드 & 푸시..."
docker buildx build --platform linux/amd64 \
  -t ${ECR_REGISTRY}/${ECR_REPO}:${IMAGE_TAG} \
  -f ${PROJECT_ROOT}/Dockerfile \
  --push ${PROJECT_ROOT}

echo "[3/4] K8s 배포..."
kubectl apply -f ${PROJECT_ROOT}/k8s/bank-webhook.yaml
kubectl apply -f ${PROJECT_ROOT}/k8s/ingress.yaml

echo "[4/4] 배포 재시작..."
kubectl rollout restart deployment/bank-webhook -n ${NAMESPACE}
kubectl rollout status deployment/bank-webhook -n ${NAMESPACE} --timeout=180s

echo ""
echo "=== 배포 완료 ==="
kubectl get pods -n ${NAMESPACE} -l app=bank-webhook
echo "webhook endpoint: https://bank-webhook.a3o18.cloud/webhook"
