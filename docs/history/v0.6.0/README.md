# Branch history at the v0.6.0 rollout

The [branch index](branches.tsv) records the 2,061 branch names on GitHub on January 1, 2027, before
consolidation. Each row identifies the exact tip then held by that name. Several names pointed to
the same commit. The main row records the starting point, before the fast-forward that incorporated
pull request #1.

The product, packaging and checks follow the reviewed tree at
`5eb3604637d297dddeff46259c717beb72c90fcf`. The merge preserves the earlier diagnostic runs,
alternative implementations, fixtures and signed reviews as Git history. They are available for
comparison without enabling old CI jobs, replacing the current installers or treating past
observations as release approvals.

## Find a former branch

Use a clone with full history. For example, these commands show the Linux fixture work and compare
its tests with the rollout.

```sh
index=docs/history/v0.6.0/branches.tsv
branch=codex/linux-fixture-deadline-537
tip=$(awk -F '\t' -v name="$branch" '$1 == name { print $2 }' "$index")
git merge-base --is-ancestor "$tip" main
git show --stat "$tip"
git diff "$tip" 5eb3604637d297dddeff46259c717beb72c90fcf -- tests/linux-fixture-deadline.test.ts
```

Use `git ls-tree -r --name-only "$tip"` to list the files at that point. Use
`git show "$tip:path/to/file"` to read a specific version. Historical scripts and workflow
definitions may refer to retired services, old runners or one-time evidence.

## Read the index

- **branch** and **commit** give the original branch name and full Git object ID.
- **base** is the common ancestor with the rollout commit. An independent history has no common
  base.
- **integration** distinguishes work already in the rollout from the histories joined during
  consolidation. A branch can enter through a later descendant.

## Historical documents

The [December handoff](2026-12/v060-20261229.md) describes release preparation on December 29. The
[October notes](2026-10/) cover the Windows metadata pilot and its supporting test fixtures. These
records reflect the state of the project on their respective dates. For current installation
instructions see [Downloads](../../downloads.md).

## Verify a Linux memory decision

While main is at version 0.6.0, each new main commit needs its own independent Linux fast review.
The signed decision for that exact commit lives in a Git note. This lets CI read it after cleanup of
the temporary review branches. To inspect the decision for a reviewed main commit, run these
commands in a clean checkout of that commit.

```sh
commit=$(git rev-parse HEAD)
ref="refs/notes/diagnostic-hub/linux-fast/$commit"
git fetch --no-tags origin "$ref"
git cat-file blob "FETCH_HEAD:$commit"
```

The CI reader requires exactly one regular file and checks the review signature, source commit,
tree, fingerprint, policy bytes and scope. The original version workflow uses the review reference
defined in the tagged checkout. A decision for one commit cannot qualify another.

The consolidation used separate [calibration](checks/v060-merge-calibration.yml) and
[trial](checks/v060-merge-reviewed-trial.yml) workflows from commit
`05ac68f5f1e7991224858547bfa6e11d146d137c`. Both recipes read the exact commit and tree from the
diagnostic branch name. The trial also pins the digest of the independently reviewed policy bytes.
These copies are for reference and do not register additional workflows on main.
