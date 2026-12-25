/* quick_clock.c - a clock that runs QUICK_CLOCK times as fast, for LinuxCNC's own programs only (rtapi_app, milltask, io ...): a pretend mill then cuts an hour's program in a few
 * minutes, and all of it stays as it is on the real one, counted in its own milliseconds: the ways, the feeds, the accelerations, how far it looks ahead. run-air-check.sh builds it
 * (AIR_CHECK_HASTE) and names it in LD_PRELOAD. The console's service and the page keep the real clock.
 *
 *   cc -O2 -shared -fPIC -o quick_clock.so quick_clock.c -ldl
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <poll.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/select.h>
#include <sys/sem.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static const char *const OURS[] = {"rtapi_app", "milltask", "linuxcncsvr", "io", "halui", NULL};
static double haste = 1;
static int (*real_get)(clockid_t, struct timespec *);
static int (*real_nap)(clockid_t, int, const struct timespec *, struct timespec *);
static int (*real_select)(int, fd_set *, fd_set *, fd_set *, struct timeval *);
static int (*real_sem)(int, struct sembuf *, size_t, const struct timespec *);

static void begin(void) {
    static int done;
    if (done) return;
    real_get = dlsym(RTLD_NEXT, "clock_gettime");
    real_nap = dlsym(RTLD_NEXT, "clock_nanosleep");
    real_select = dlsym(RTLD_NEXT, "select");
    real_sem = dlsym(RTLD_NEXT, "semtimedop");
    const char *q = getenv("QUICK_CLOCK"), *me = program_invocation_short_name;
    if (q && atof(q) > 1) for (int i = 0; OURS[i]; i++) if (!strcmp(me, OURS[i])) haste = atof(q);
    if (haste > 1) prctl(PR_SET_TIMERSLACK, 1000);
    done = 1;
}
__attribute__((constructor)) static void at_start(void) { begin(); }

static double sec(const struct timespec *t) { return t->tv_sec + 1e-9 * t->tv_nsec; }
static struct timespec spec(double s) {
    struct timespec t;
    if (s < 0) s = 0;
    t.tv_sec = (time_t)s; t.tv_nsec = (long)((s - (double)t.tv_sec) * 1e9);
    return t;
}
/* (whole nanoseconds since the machine came up: a double has them to a part of a microsecond for months) */
static long long quick(const struct timespec *t) { return (long long)((__int128)(t->tv_sec * 1000000000LL + t->tv_nsec) * (long long)(haste * 1000) / 1000); }

int clock_gettime(clockid_t c, struct timespec *t) {
    begin();
    int r = real_get(c, t);
    if (r || haste <= 1 || (c != CLOCK_MONOTONIC && c != CLOCK_REALTIME)) return r;
    if (c == CLOCK_REALTIME) return r;             /* (the time of day stays) */
    long long n = quick(t);
    t->tv_sec = n / 1000000000LL; t->tv_nsec = n % 1000000000LL;
    return 0;
}
/* what measures lengths of time by the time of day (NML's timers) gets the quick clock too */
int gettimeofday(struct timeval *restrict tv, void *restrict tz) {
    (void)tz;
    begin();
    struct timespec t;
    real_get(haste > 1 ? CLOCK_MONOTONIC : CLOCK_REALTIME, &t);
    long long n = haste > 1 ? quick(&t) : t.tv_sec * 1000000000LL + t.tv_nsec;
    tv->tv_sec = n / 1000000000LL; tv->tv_usec = n % 1000000000LL / 1000;
    return 0;
}
int clock_nanosleep(clockid_t c, int flags, const struct timespec *want, struct timespec *left) {
    begin();
    if (haste <= 1) return real_nap(c, flags, want, left);
    if ((flags & TIMER_ABSTIME) && c == CLOCK_MONOTONIC) {
        long long n = (long long)((__int128)(want->tv_sec * 1000000000LL + want->tv_nsec) * 1000 / (long long)(haste * 1000));
        struct timespec t = {n / 1000000000LL, n % 1000000000LL};
        return real_nap(c, flags, &t, left);
    }
    if (flags & TIMER_ABSTIME) return real_nap(c, flags, want, left);
    struct timespec t = spec(sec(want) / haste);
    return real_nap(c, flags, &t, left);
}
int nanosleep(const struct timespec *want, struct timespec *left) { int r = clock_nanosleep(CLOCK_MONOTONIC, 0, want, left); if (r) { errno = r; return -1; } return 0; }
int usleep(useconds_t us) { struct timespec t = {us / 1000000, us % 1000000 * 1000L}; return nanosleep(&t, NULL); }
int select(int n, fd_set *r, fd_set *w, fd_set *e, struct timeval *tv) {
    begin();
    if (haste <= 1 || !tv) return real_select(n, r, w, e, tv);
    long long us = (long long)((tv->tv_sec * 1000000LL + tv->tv_usec) / haste);
    struct timeval t = {us / 1000000, us % 1000000};
    return real_select(n, r, w, e, &t);
}
int semtimedop(int id, struct sembuf *ops, size_t n, const struct timespec *want) {
    begin();
    if (haste <= 1 || !want) return real_sem(id, ops, n, want);
    struct timespec t = spec(sec(want) / haste);
    return real_sem(id, ops, n, &t);
}
