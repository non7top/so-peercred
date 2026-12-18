/*
 * so-peercred: read the peer credentials of a connected UNIX domain socket.
 *
 * Plain Node-API (C, no C++ and no node-addon-api), so one binary per
 * OS/arch/libc loads in every Node.js and Bun that implements NAPI_VERSION 8.
 * Every failure returns null to JavaScript; nothing here throws.
 */
#define NAPI_VERSION 8
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif

#include <node_api.h>

#include <errno.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <sys/un.h>
#include <unistd.h>

#if defined(__linux__)
#define SO_PEERCRED_SUPPORTED 1
#elif defined(__APPLE__)
#define SO_PEERCRED_SUPPORTED 1
#else
#define SO_PEERCRED_SUPPORTED 0
#endif

/* Only a connected AF_UNIX socket has credentials worth trusting. */
static int is_connected_unix_socket(int fd) {
  struct sockaddr_storage ss;
  socklen_t len = (socklen_t)sizeof(ss);
  memset(&ss, 0, sizeof(ss));
  if (getsockname(fd, (struct sockaddr *)&ss, &len) != 0) return 0;
  if (ss.ss_family != AF_UNIX) return 0;

  len = (socklen_t)sizeof(ss);
  memset(&ss, 0, sizeof(ss));
  /* ENOTCONN for a listening or unconnected socket */
  if (getpeername(fd, (struct sockaddr *)&ss, &len) != 0) return 0;
  return 1;
}

/* pid is -1 when the OS cannot or will not report it. */
static int read_credentials(int fd, int64_t *pid, uint32_t *uid, uint32_t *gid) {
  if (!is_connected_unix_socket(fd)) return 0;
  *pid = -1;

#if defined(__linux__)
  struct ucred cred;
  socklen_t len = (socklen_t)sizeof(cred);
  memset(&cred, 0, sizeof(cred));
  if (getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &cred, &len) != 0) return 0;
  if (len != (socklen_t)sizeof(cred)) return 0;
  /* pid 0 means the peer is outside this PID namespace */
  if (cred.pid > 0) *pid = (int64_t)cred.pid;
  *uid = (uint32_t)cred.uid;
  *gid = (uint32_t)cred.gid;
  return 1;
#elif defined(__APPLE__)
  uid_t u;
  gid_t g;
  if (getpeereid(fd, &u, &g) != 0) return 0;
  *uid = (uint32_t)u;
  *gid = (uint32_t)g;
  pid_t p = 0;
  socklen_t plen = (socklen_t)sizeof(p);
  /* SOL_LOCAL and LOCAL_PEERPID come from <sys/un.h> */
  if (getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &p, &plen) == 0 &&
      plen == (socklen_t)sizeof(p) && p > 0) {
    *pid = (int64_t)p;
  }
  return 1;
#else
  (void)uid;
  (void)gid;
  return 0;
#endif
}

static napi_value make_null(napi_env env) {
  napi_value out;
  if (napi_get_null(env, &out) != napi_ok) return NULL;
  return out;
}

static napi_value PeerCred(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok) {
    return make_null(env);
  }
  if (argc < 1) return make_null(env);

  napi_valuetype type;
  if (napi_typeof(env, argv[0], &type) != napi_ok || type != napi_number) {
    return make_null(env);
  }
  int32_t fd;
  if (napi_get_value_int32(env, argv[0], &fd) != napi_ok || fd < 0) {
    return make_null(env);
  }

  int64_t pid = -1;
  uint32_t uid = 0, gid = 0;
  if (!read_credentials((int)fd, &pid, &uid, &gid)) return make_null(env);

  napi_value result, v_pid, v_uid, v_gid;
  if (napi_create_object(env, &result) != napi_ok) return make_null(env);
  if (pid > 0) {
    if (napi_create_int64(env, pid, &v_pid) != napi_ok) return make_null(env);
  } else if (napi_get_null(env, &v_pid) != napi_ok) {
    return make_null(env);
  }
  if (napi_create_uint32(env, uid, &v_uid) != napi_ok) return make_null(env);
  if (napi_create_uint32(env, gid, &v_gid) != napi_ok) return make_null(env);
  if (napi_set_named_property(env, result, "pid", v_pid) != napi_ok) return make_null(env);
  if (napi_set_named_property(env, result, "uid", v_uid) != napi_ok) return make_null(env);
  if (napi_set_named_property(env, result, "gid", v_gid) != napi_ok) return make_null(env);
  return result;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value fn, supported;
  if (napi_create_function(env, "peerCred", NAPI_AUTO_LENGTH, PeerCred, NULL, &fn) != napi_ok) {
    return NULL;
  }
  if (napi_set_named_property(env, exports, "peerCred", fn) != napi_ok) return NULL;
  if (napi_get_boolean(env, SO_PEERCRED_SUPPORTED, &supported) != napi_ok) return NULL;
  if (napi_set_named_property(env, exports, "supported", supported) != napi_ok) return NULL;
  return exports;
}

NAPI_MODULE(so_peercred, Init)
