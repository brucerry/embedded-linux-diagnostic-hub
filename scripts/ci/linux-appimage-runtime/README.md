# Private qualification of the Linux x86-64 AppImage runtime

This lane builds and checks the runtime only. It does not publish an AppImage, upload
dependencies, or qualify FUSE mounts. The vendored source is derived from
[AppImage/type2-runtime at fedfad5](https://github.com/AppImage/type2-runtime/tree/fedfad51acc2860b2916a1eef32ba4a500ff31ef);
its MIT license is in the recipe directory. Local changes are the checked extraction cleanup,
a fixed build version, and bounded offline static-library build inputs. The MIT license applies to
the runtime source, not to the libraries it statically links. Distribution and corresponding
source obligations are separate from this build-only test.

The exact Alpine x86-64 layer, APK indexes, 97 APK archives, and source archives are verified
before the offline build. Binding both indexes to observed digests makes this a fail-closed
qualification of one snapshot; if Alpine rotates either index, repeat the closure review before
changing the digests. No dependency archives or binary outputs are committed or uploaded.
