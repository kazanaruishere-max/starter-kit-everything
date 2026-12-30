// Opt-in Robotics / ROS 2 domain pack helpers (zero runtime dependencies, ESM).
// Strictly inert for non-robotics repositories unless indicators exist or
// domainProfile === "robotics" is explicitly configured.

import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { checkSafePathInRoot } from "../fs-safe.mjs";

export const ROBOTICS_DOMAIN_PROFILE = "robotics";

export const ROBOTICS_MANIFEST_NAMES = Object.freeze([
  "package.xml",
]);

export const ROBOTICS_CMAKE_MAX_BYTES = 64 * 1024;
export const ROBOTICS_CMAKE_MARKER_RE = /\b(?:ament_cmake|ament_python|catkin|rclcpp|rclpy|roscpp|rospy|moveit|gazebo_ros)\b/;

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

function readFileHeadSafe(root, relPath, maxBytes = ROBOTICS_CMAKE_MAX_BYTES) {
  if (!root) return null;
  const safe = checkSafePathInRoot(root, relPath, {
    allowAbsoluteInside: false,
    mustExist: true,
    rejectSymlink: true,
  });
  if (!safe.ok) return null;
  let fd;
  try {
    const st = statSync(safe.fullPath);
    if (!st.isFile()) return null;
    const len = Math.min(st.size, maxBytes);
    if (len <= 0) return "";
    fd = openSync(safe.fullPath, "r");
    const buf = Buffer.alloc(len);
    const bytesRead = readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore close error */ }
    }
  }
}

export function hasRoboticsCmakeMarker(root, relPath) {
  const text = readFileHeadSafe(root, relPath, ROBOTICS_CMAKE_MAX_BYTES);
  if (!text) return false;
  const uncommented = text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, ""))
    .join("\n");
  return ROBOTICS_CMAKE_MARKER_RE.test(uncommented);
}

export function detectRoboticsIndicators(files, { root = null } = {}) {
  if (!Array.isArray(files) || files.length === 0) return [];
  const hits = new Set();
  for (const raw of files) {
    const rel = normalizePosix(raw);
    const base = basename(rel);
    if (ROBOTICS_MANIFEST_NAMES.includes(base) || ROBOTICS_MODEL_EXT_RE.test(rel)) {
      hits.add(rel);
    } else if (base === "CMakeLists.txt" && root && hasRoboticsCmakeMarker(root, rel)) {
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
    return { active: true, reason: "domain_profile", indicators: detectRoboticsIndicators(files, { root }) };
  }

  const fileIndicators = detectRoboticsIndicators(files, { root });
  if (fileIndicators.length > 0) {
    return { active: true, reason: "indicators", indicators: fileIndicators };
  }

  if (root) {
    const rootIndicators = [];
    for (const name of ROBOTICS_MANIFEST_NAMES) {
      const safe = checkSafePathInRoot(root, name, {
        allowAbsoluteInside: false,
        mustExist: true,
        rejectSymlink: true,
      });
      if (safe.ok) rootIndicators.push(name);
    }
    if (hasRoboticsCmakeMarker(root, "CMakeLists.txt")) {
      rootIndicators.push("CMakeLists.txt");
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
