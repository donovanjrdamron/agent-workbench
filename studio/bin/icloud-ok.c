#include <sys/resource.h>
#include <unistd.h>
#include <stdio.h>
// Lets this process (and what it runs) download iCloud files that macOS moved to the cloud.
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: icloud-ok <program> [args]\n"); return 2; }
  if (setiopolicy_np(IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES, IOPOL_SCOPE_PROCESS, IOPOL_MATERIALIZE_DATALESS_FILES_ON) != 0) perror("setiopolicy_np");
  execvp(argv[1], argv + 1); perror("exec"); return 127;
}
