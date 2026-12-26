export const nairobiTime = (time: string) => new Date(time).toLocaleString("en-KE", {
  timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short",
});
