import { describe, expect, it } from "vitest";
import { besideOf, route, slotsFor, walkable } from "./gameField";

const key = (t: readonly [number, number]) => `${t[0]},${t[1]}`;

describe("slotsFor", () => {
  it("일정이 없으면 깃발도 없다", () => {
    // when
    const slots = slotsFor(0);
    // then
    expect(slots).toEqual([]);
  });

  it("15곳까지는 모두 다른 길 칸에 깃발을 꽂는다", () => {
    for (let n = 1; n <= 15; n++) {
      // when
      const slots = slotsFor(n);
      // then
      expect(slots).toHaveLength(n);
      expect(new Set(slots.map(key)).size).toBe(n);
      expect(slots.every(([x, y]) => walkable(x, y))).toBe(true);
    }
  });

  it("일정이 둘이면 서로 멀리 떨어진 칸에 꽂는다", () => {
    // when
    const [a, b] = slotsFor(2);
    // then
    expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBeGreaterThan(4);
  });

  it("일정이 아주 많아도 일정 수만큼 길 칸을 돌려준다", () => {
    // when
    const slots = slotsFor(50);
    // then
    expect(slots).toHaveLength(50);
    expect(slots.every(([x, y]) => walkable(x, y))).toBe(true);
  });
});

describe("route", () => {
  it("모든 깃발 칸 사이를 길로만 한 칸씩 걸어서 갈 수 있다", () => {
    // given
    const slots = slotsFor(36);
    for (const a of slots) for (const b of slots) {
      if (key(a) === key(b)) continue;
      // when
      const steps = route(a, b);
      // then
      expect(steps.at(-1)).toEqual(b);
      let prev = a;
      for (const s of steps) {
        expect(Math.abs(s[0] - prev[0]) + Math.abs(s[1] - prev[1])).toBe(1);
        expect(walkable(s[0], s[1])).toBe(true);
        prev = s;
      }
    }
  });

  it("이미 도착한 칸이면 걸을 칸이 없다", () => {
    // when
    const steps = route([1, 5], [1, 5]);
    // then
    expect(steps).toEqual([]);
  });

  it("길이 아닌 칸으로는 가지 않는다", () => {
    // when
    const steps = route([1, 5], [3, 3]);
    // then
    expect(steps).toEqual([]);
  });
});

describe("besideOf", () => {
  it("같이 가는 사람은 바로 옆 길 칸에 선다", () => {
    // when
    const t = besideOf([1, 5]);
    // then
    expect(Math.abs(t[0] - 1) + Math.abs(t[1] - 5)).toBe(1);
    expect(walkable(t[0], t[1])).toBe(true);
  });
});
