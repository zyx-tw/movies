// The hosted service's wording (movies.zyx.tw): Kilo hears about seats, and Vieshow is read
// by the agent on kilo. The npm package does not ship this file.
export const HOSTED_MCP = {
  instructions: `Movies finds showings of a film in Hsinchu, Taoyuan and Greater Taipei, reads their seat maps and watches a showing for good seats, for one person.
- showtimes takes the film the person names (Chinese or English title, any part of it), a city and a date. It reads Broadway, Shin Kong and Vieshow from their own sites, and atmovies for every other cinema (today only). version names the hall type when the cinema gives it: Dolby Cinema, IMAX, LUXE, 3D. Read "sources": tell the person which cinemas are missing when a source failed.
- seats reads one showing: counts, the best free seats (middle rows, middle of the row) and the map as text. Only Broadway, Shin Kong (新光影城) and Vieshow showings have seat maps; for the other chains say there is none, they need a login.
- Vieshow is read with the real Chrome on kilo at a human pace: a whole city can take a minute, so pass cinema when the person named one. While a Vieshow watch runs, nothing else reads Vieshow and seats answers from the last read. After a failure Vieshow pauses for an hour: say so, do not retry.
- watch tells Kilo when a number of good seats side by side are free at a showing: Broadway and Shin Kong every 5 minutes, Vieshow every 15 minutes and one Vieshow watch at a time. It stops at the start time.
- Movies never logs in, picks seats or buys. Give the person the cinema's own link to buy.`,
  watchLead: "Watch a showing: Kilo is told when `size` good seats side by side are free. ",
}

export const HOSTED_TEXT = {
  vieshowNote: "read with the real Chrome on kilo",
  watchNote: (size) => `Kilo is told when ${size} good seats side by side are free. It stops at the start time.`,
}
