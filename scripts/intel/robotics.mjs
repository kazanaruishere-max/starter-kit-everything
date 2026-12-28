// Opt-in Robotics / ROS 2 domain pack helpers (zero runtime dependencies, ESM).
// Strictly inert for non-robotics repositories unless indicators exist or
// domainProfile === "robotics" is explicitly configured.

import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export const ROBOTICS_DOMAIN_PROFILE = "robotics";

export const ROBOTICS_MANIFEST_NAMES = Object.freeze([
  "package.xml",
  "CMakeLists.txt",
]);

export const ROBOTICS_MODEL_EXT_RE = /\.(?:urdf|xacro|sdf)$/i;

export const ROBOTICS_TIER_C_PATTERNS = Object.freeze([
  "**/*.urdf",
  "**/*.xacro",
  "**/*.sdf",
  "**/*pid*.yaml",
  "**/*controllers*.yaml",
  "**/*joint_limits*.yaml",
]);

export const ROBOTICS_TIER_D_PATTERNS = Object.freeze([
  "**/*safety_limits*",
  "**/*estop*",
  "**/*e_stop*",
  "**/*emergency_stop*",
  "**/*torque_limits*",
]);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizePosix(relPath) {
  return String(relPath).replaceAll("\\", "/").replace(/^\.\//, "");
}

export function readDomainProfile(root) {
  const cfgPath = join(root, "ske.config.json");
  if (!existsSync(cfgPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, "utf8"));
    return typeof parsed?.domainProfile === "string" && parsed.domainProfile.trim()
      ? parsed.domainProfile.trim().toLowerCase()
      : null;
  } catch {
    return null;
  }
}

export function detectRoboticsIndicators(files) {
  if (!Array.isArray(files) || files.length === 0) return [];
  const hits = new Set();
  for (const raw of files) {
    const rel = normalizePosix(raw);
    const base = basename(rel);
    if (ROBOTICS_MANIFEST_NAMES.includes(base) || ROBOTICS_MODEL_EXT_RE.test(rel)) {
      hits.add(rel);
    }
  }
  return [...hits].sort(compareStrings);
}

export function isRoboticsDomain(root, { files = [], domainProfile = null } = {}) {
  const explicit = typeof domainProfile === "string" && domainProfile.trim()
    ? domainProfile.trim().toLowerCase()
    : readDomainProfile(root);
  if (explicit === ROBOTICS_DOMAIN_PROFILE) {
    return { active: true, reason: "domain_profile", indicators: detectRoboticsIndicators(files) };
  }

  const fileIndicators = detectRoboticsIndicators(files);
  if (fileIndicators.length > 0) {
    return { active: true, reason: "indicators", indicators: fileIndicators };
  }

  if (root) {
    const rootIndicators = [];
    for (const name of ROBOTICS_MANIFEST_NAMES) {
      if (existsSync(join(root, name))) rootIndicators.push(name);
    }
    if (rootIndicators.length > 0) {
      return { active: true, reason: "root_manifest", indicators: rootIndicators.sort(compareStrings) };
    }
  }

  return { active: false, reason: null, indicators: [] };
}

export function getRoboticsNativeTools({ hasPython = false } = {}) {
  const tools = [
    {
      tool: "colcon test",
      source: "robotics-pack",
      command: "colcon test",
      reason: "ROS 2 workspace package build and test execution",
    },
    {
      tool: "ament_lint",
      source: "robotics-pack",
      command: "ament_lint_auto",
      reason: "ROS 2 style, copyright, and cmake/package.xml lint checks",
    },
    {
      tool: "clang-format",
      source: "robotics-pack",
      command: "clang-format --dry-run --Werror",
      reason: "C/C++ formatting verification for robot control nodes",
    },
    {
      tool: "cppcheck",
      source: "robotics-pack",
      command: "cppcheck --enable=warning,style src/",
      reason: "C/C++ static analysis for memory safety and undefined behavior",
    },
  ];
  if (hasPython) {
    tools.push({
      tool: "pytest",
      source: "robotics-pack",
      command: "pytest",
      reason: "Unit/integration tests for Python ROS 2 nodes",
    });
  }
  return tools;
}
