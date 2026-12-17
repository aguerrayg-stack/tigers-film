"use client";

import { useState } from "react";

/** Date input that defaults to today in the coach's own time zone. */
export default function TodayInput({ name }: { name: string }) {
  const [value, setValue] = useState(() => new Date().toLocaleDateString("en-CA"));
  return <input name={name} type="date" className="input" value={value} onChange={(e) => setValue(e.target.value)} required />;
}
