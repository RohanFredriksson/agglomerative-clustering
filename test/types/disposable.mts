import { createWorker } from 'agglomerative-clustering/worker';
declare const imageData: ImageData;
async function main() {
    await using worker = createWorker();
    const clustering = await worker.buildClustering(imageData);
    clustering.getPalette(4);
}
void main;
