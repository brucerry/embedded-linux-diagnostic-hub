# Private qualification of the Linux x86-64 AppImage runtime

This lane builds and checks the runtime only. It does not publish an AppImage, upload
dependencies, or qualify FUSE mounts. The vendored source is derived from
[AppImage/type2-runtime at fedfad5](https://github.com/AppImage/type2-runtime/tree/fedfad51acc2860b2916a1eef32ba4a500ff31ef);
its MIT license is in the recipe directory. Local changes are the checked extraction cleanup,
a fixed build version, and bounded offline static-library build inputs. The MIT license applies to
the runtime source, not to the libraries it statically links. Distribution and corresponding
source obligations are separate from this build-only test.

The exact Alpine x86-64 layer, APK indexes, 97 APK archives, and source archives are verified
before the offline build. The two original signed index archives under `signed-indexes/`
are frozen repository metadata, not installation packages. They came from the official
Alpine v3.21 x86-64 main and community CDN paths. The input manifest pins both archives;
the offline build verifies their signatures as before. Unrelated changes to the live indexes
cannot change the selected snapshot. Each of the 97 APKs still downloads from the official
package repository and must match its byte lock. If a pinned APK disappears, stop and review the
dependency closure instead of silently replacing it. No APK archives or build outputs are committed
or uploaded.
