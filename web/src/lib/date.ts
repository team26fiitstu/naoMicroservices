// Server timestamps are UTC, older ones without timezone suffix
export const parseDate = (value: string) => new Date(/Z|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);

export const formatDateTime = (value: string) =>
  parseDate(value).toLocaleString("sk-SK", {
    day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
