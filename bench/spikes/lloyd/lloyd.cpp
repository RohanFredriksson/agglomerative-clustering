// The recipe's k-means loop in C++, for timing what a built-in would cost. Built to WebAssembly with the library's
// flags (-O3 -msimd128) by build.sh. A plain exhaustive scan, four palette entries at a time with GCC/Clang vector
// extensions (as WardGrid::search does), in float: no index over the palette, so a built-in could be faster still.
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <limits>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

typedef float f4 __attribute__((vector_size(16)));
typedef int32_t i4 __attribute__((vector_size(16)));

extern "C" {

// points: n x 3 floats; weights: n floats; centres: k x 3 floats, refined in place. Returns the rounds run.
EMSCRIPTEN_KEEPALIVE int refine(const float* points, const float* weights, int n, float* centres, int k, int rounds) {
    const int lanes = (k + 3) / 4;
    f4* cx = static_cast<f4*>(aligned_alloc(16, lanes * 16));
    f4* cy = static_cast<f4*>(aligned_alloc(16, lanes * 16));
    f4* cz = static_cast<f4*>(aligned_alloc(16, lanes * 16));
    double* sums = static_cast<double*>(malloc(sizeof(double) * 4 * k));
    int32_t* label = static_cast<int32_t*>(malloc(sizeof(int32_t) * n));
    for (int i = 0; i < n; i++) label[i] = -1;
    int done = 0;
    for (; done < rounds; done++) {
        for (int l = 0; l < lanes; l++) {
            for (int c = 0; c < 4; c++) {
                int j = l * 4 + c;
                bool real = j < k;
                cx[l][c] = real ? centres[j * 3] : 1e30f;
                cy[l][c] = real ? centres[j * 3 + 1] : 1e30f;
                cz[l][c] = real ? centres[j * 3 + 2] : 1e30f;
            }
        }
        memset(sums, 0, sizeof(double) * 4 * k);
        int moved = 0;
        for (int i = 0; i < n; i++) {
            f4 x = f4{} + points[i * 3], y = f4{} + points[i * 3 + 1], z = f4{} + points[i * 3 + 2];
            f4 best = f4{} + std::numeric_limits<float>::infinity();
            i4 at = i4{}, index = i4{0, 1, 2, 3};
            for (int l = 0; l < lanes; l++) {
                f4 dx = x - cx[l], dy = y - cy[l], dz = z - cz[l];
                f4 d = dx * dx + dy * dy + dz * dz;
                i4 better = d < best;
                best = better ? d : best;
                at = better ? index : at;
                index += 4;
            }
            float b = best[0]; int j = at[0];
            for (int c = 1; c < 4; c++) if (best[c] < b || (best[c] == b && at[c] < j)) { b = best[c]; j = at[c]; }
            if (label[i] != j) { label[i] = j; moved++; }
            double w = weights[i];
            sums[j * 4] += w * points[i * 3]; sums[j * 4 + 1] += w * points[i * 3 + 1]; sums[j * 4 + 2] += w * points[i * 3 + 2]; sums[j * 4 + 3] += w;
        }
        if (!moved) break;
        for (int j = 0; j < k; j++) {
            if (sums[j * 4 + 3] > 0) for (int c = 0; c < 3; c++) centres[j * 3 + c] = float(sums[j * 4 + c] / sums[j * 4 + 3]);
        }
    }
    free(cx); free(cy); free(cz); free(sums); free(label);
    return done;
}

EMSCRIPTEN_KEEPALIVE void* allocate(int bytes) { return malloc(bytes); }
EMSCRIPTEN_KEEPALIVE void release(void* p) { free(p); }

}
