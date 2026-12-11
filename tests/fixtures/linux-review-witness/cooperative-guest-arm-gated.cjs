var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../hub/node_modules/semver/internal/constants.js
var require_constants = __commonJS({
  "../hub/node_modules/semver/internal/constants.js"(exports2, module2) {
    "use strict";
    var SEMVER_SPEC_VERSION = "2.0.0";
    var MAX_LENGTH = 256;
    var MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER || /* istanbul ignore next */
    9007199254740991;
    var MAX_SAFE_COMPONENT_LENGTH = 16;
    var MAX_SAFE_BUILD_LENGTH = MAX_LENGTH - 6;
    var RELEASE_TYPES = [
      "major",
      "premajor",
      "minor",
      "preminor",
      "patch",
      "prepatch",
      "prerelease"
    ];
    module2.exports = {
      MAX_LENGTH,
      MAX_SAFE_COMPONENT_LENGTH,
      MAX_SAFE_BUILD_LENGTH,
      MAX_SAFE_INTEGER,
      RELEASE_TYPES,
      SEMVER_SPEC_VERSION,
      FLAG_INCLUDE_PRERELEASE: 1,
      FLAG_LOOSE: 2
    };
  }
});

// ../hub/node_modules/semver/internal/debug.js
var require_debug = __commonJS({
  "../hub/node_modules/semver/internal/debug.js"(exports2, module2) {
    "use strict";
    var debug = typeof process === "object" && process.env && process.env.NODE_DEBUG && /\bsemver\b/i.test(process.env.NODE_DEBUG) ? (...args) => console.error("SEMVER", ...args) : () => {
    };
    module2.exports = debug;
  }
});

// ../hub/node_modules/semver/internal/re.js
var require_re = __commonJS({
  "../hub/node_modules/semver/internal/re.js"(exports2, module2) {
    "use strict";
    var {
      MAX_SAFE_COMPONENT_LENGTH,
      MAX_SAFE_BUILD_LENGTH,
      MAX_LENGTH
    } = require_constants();
    var debug = require_debug();
    exports2 = module2.exports = {};
    var re = exports2.re = [];
    var safeRe = exports2.safeRe = [];
    var src = exports2.src = [];
    var safeSrc = exports2.safeSrc = [];
    var t = exports2.t = {};
    var R = 0;
    var LETTERDASHNUMBER = "[a-zA-Z0-9-]";
    var safeRegexReplacements = [
      ["\\s", 1],
      ["\\d", MAX_LENGTH],
      [LETTERDASHNUMBER, MAX_SAFE_BUILD_LENGTH]
    ];
    var makeSafeRegex = (value) => {
      for (const [token, max] of safeRegexReplacements) {
        value = value.split(`${token}*`).join(`${token}{0,${max}}`).split(`${token}+`).join(`${token}{1,${max}}`);
      }
      return value;
    };
    var createToken = (name2, value, isGlobal) => {
      const safe = makeSafeRegex(value);
      const index = R++;
      debug(name2, index, value);
      t[name2] = index;
      src[index] = value;
      safeSrc[index] = safe;
      re[index] = new RegExp(value, isGlobal ? "g" : void 0);
      safeRe[index] = new RegExp(safe, isGlobal ? "g" : void 0);
    };
    createToken("NUMERICIDENTIFIER", "0|[1-9]\\d*");
    createToken("NUMERICIDENTIFIERLOOSE", "\\d+");
    createToken("NONNUMERICIDENTIFIER", `\\d*[a-zA-Z-]${LETTERDASHNUMBER}*`);
    createToken("MAINVERSION", `(${src[t.NUMERICIDENTIFIER]})\\.(${src[t.NUMERICIDENTIFIER]})\\.(${src[t.NUMERICIDENTIFIER]})`);
    createToken("MAINVERSIONLOOSE", `(${src[t.NUMERICIDENTIFIERLOOSE]})\\.(${src[t.NUMERICIDENTIFIERLOOSE]})\\.(${src[t.NUMERICIDENTIFIERLOOSE]})`);
    createToken("PRERELEASEIDENTIFIER", `(?:${src[t.NONNUMERICIDENTIFIER]}|${src[t.NUMERICIDENTIFIER]})`);
    createToken("PRERELEASEIDENTIFIERLOOSE", `(?:${src[t.NONNUMERICIDENTIFIER]}|${src[t.NUMERICIDENTIFIERLOOSE]})`);
    createToken("PRERELEASE", `(?:-(${src[t.PRERELEASEIDENTIFIER]}(?:\\.${src[t.PRERELEASEIDENTIFIER]})*))`);
    createToken("PRERELEASELOOSE", `(?:-?(${src[t.PRERELEASEIDENTIFIERLOOSE]}(?:\\.${src[t.PRERELEASEIDENTIFIERLOOSE]})*))`);
    createToken("BUILDIDENTIFIER", `${LETTERDASHNUMBER}+`);
    createToken("BUILD", `(?:\\+(${src[t.BUILDIDENTIFIER]}(?:\\.${src[t.BUILDIDENTIFIER]})*))`);
    createToken("FULLPLAIN", `v?${src[t.MAINVERSION]}${src[t.PRERELEASE]}?${src[t.BUILD]}?`);
    createToken("FULL", `^${src[t.FULLPLAIN]}$`);
    createToken("LOOSEPLAIN", `[v=\\s]*${src[t.MAINVERSIONLOOSE]}${src[t.PRERELEASELOOSE]}?${src[t.BUILD]}?`);
    createToken("LOOSE", `^${src[t.LOOSEPLAIN]}$`);
    createToken("GTLT", "((?:<|>)?=?)");
    createToken("XRANGEIDENTIFIERLOOSE", `${src[t.NUMERICIDENTIFIERLOOSE]}|x|X|\\*`);
    createToken("XRANGEIDENTIFIER", `${src[t.NUMERICIDENTIFIER]}|x|X|\\*`);
    createToken("XRANGEPLAIN", `[v=\\s]*(${src[t.XRANGEIDENTIFIER]})(?:\\.(${src[t.XRANGEIDENTIFIER]})(?:\\.(${src[t.XRANGEIDENTIFIER]})(?:${src[t.PRERELEASE]})?${src[t.BUILD]}?)?)?`);
    createToken("XRANGEPLAINLOOSE", `[v=\\s]*(${src[t.XRANGEIDENTIFIERLOOSE]})(?:\\.(${src[t.XRANGEIDENTIFIERLOOSE]})(?:\\.(${src[t.XRANGEIDENTIFIERLOOSE]})(?:${src[t.PRERELEASELOOSE]})?${src[t.BUILD]}?)?)?`);
    createToken("XRANGE", `^${src[t.GTLT]}\\s*${src[t.XRANGEPLAIN]}$`);
    createToken("XRANGELOOSE", `^${src[t.GTLT]}\\s*${src[t.XRANGEPLAINLOOSE]}$`);
    createToken("COERCEPLAIN", `${"(^|[^\\d])(\\d{1,"}${MAX_SAFE_COMPONENT_LENGTH}})(?:\\.(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}}))?(?:\\.(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}}))?`);
    createToken("COERCE", `${src[t.COERCEPLAIN]}(?:$|[^\\d])`);
    createToken("COERCEFULL", src[t.COERCEPLAIN] + `(?:${src[t.PRERELEASE]})?(?:${src[t.BUILD]})?(?:$|[^\\d])`);
    createToken("COERCERTL", src[t.COERCE], true);
    createToken("COERCERTLFULL", src[t.COERCEFULL], true);
    createToken("LONETILDE", "(?:~>?)");
    createToken("TILDETRIM", `(\\s*)${src[t.LONETILDE]}\\s+`, true);
    exports2.tildeTrimReplace = "$1~";
    createToken("TILDE", `^${src[t.LONETILDE]}${src[t.XRANGEPLAIN]}$`);
    createToken("TILDELOOSE", `^${src[t.LONETILDE]}${src[t.XRANGEPLAINLOOSE]}$`);
    createToken("LONECARET", "(?:\\^)");
    createToken("CARETTRIM", `(\\s*)${src[t.LONECARET]}\\s+`, true);
    exports2.caretTrimReplace = "$1^";
    createToken("CARET", `^${src[t.LONECARET]}${src[t.XRANGEPLAIN]}$`);
    createToken("CARETLOOSE", `^${src[t.LONECARET]}${src[t.XRANGEPLAINLOOSE]}$`);
    createToken("COMPARATORLOOSE", `^${src[t.GTLT]}\\s*(${src[t.LOOSEPLAIN]})$|^$`);
    createToken("COMPARATOR", `^${src[t.GTLT]}\\s*(${src[t.FULLPLAIN]})$|^$`);
    createToken("COMPARATORTRIM", `(\\s*)${src[t.GTLT]}\\s*(${src[t.LOOSEPLAIN]}|${src[t.XRANGEPLAIN]})`, true);
    exports2.comparatorTrimReplace = "$1$2$3";
    createToken("HYPHENRANGE", `^\\s*(${src[t.XRANGEPLAIN]})\\s+-\\s+(${src[t.XRANGEPLAIN]})\\s*$`);
    createToken("HYPHENRANGELOOSE", `^\\s*(${src[t.XRANGEPLAINLOOSE]})\\s+-\\s+(${src[t.XRANGEPLAINLOOSE]})\\s*$`);
    createToken("STAR", "(<|>)?=?\\s*\\*");
    createToken("GTE0", "^\\s*>=\\s*0\\.0\\.0\\s*$");
    createToken("GTE0PRE", "^\\s*>=\\s*0\\.0\\.0-0\\s*$");
  }
});

// ../hub/node_modules/semver/internal/parse-options.js
var require_parse_options = __commonJS({
  "../hub/node_modules/semver/internal/parse-options.js"(exports2, module2) {
    "use strict";
    var looseOption = Object.freeze({ loose: true });
    var emptyOpts = Object.freeze({});
    var parseOptions = (options) => {
      if (!options) {
        return emptyOpts;
      }
      if (typeof options !== "object") {
        return looseOption;
      }
      return options;
    };
    module2.exports = parseOptions;
  }
});

// ../hub/node_modules/semver/internal/identifiers.js
var require_identifiers = __commonJS({
  "../hub/node_modules/semver/internal/identifiers.js"(exports2, module2) {
    "use strict";
    var numeric = /^[0-9]+$/;
    var compareIdentifiers = (a, b) => {
      if (typeof a === "number" && typeof b === "number") {
        return a === b ? 0 : a < b ? -1 : 1;
      }
      const anum = numeric.test(a);
      const bnum = numeric.test(b);
      if (anum && bnum) {
        a = +a;
        b = +b;
      }
      return a === b ? 0 : anum && !bnum ? -1 : bnum && !anum ? 1 : a < b ? -1 : 1;
    };
    var rcompareIdentifiers = (a, b) => compareIdentifiers(b, a);
    module2.exports = {
      compareIdentifiers,
      rcompareIdentifiers
    };
  }
});

// ../hub/node_modules/semver/classes/semver.js
var require_semver = __commonJS({
  "../hub/node_modules/semver/classes/semver.js"(exports2, module2) {
    "use strict";
    var debug = require_debug();
    var { MAX_LENGTH, MAX_SAFE_INTEGER } = require_constants();
    var { safeRe: re, t } = require_re();
    var parseOptions = require_parse_options();
    var { compareIdentifiers } = require_identifiers();
    var isPrereleaseIdentifier = (prerelease, identifier) => {
      const identifiers = identifier.split(".");
      if (identifiers.length > prerelease.length) {
        return false;
      }
      for (let i = 0; i < identifiers.length; i++) {
        if (compareIdentifiers(prerelease[i], identifiers[i]) !== 0) {
          return false;
        }
      }
      return true;
    };
    var SemVer = class _SemVer {
      constructor(version3, options) {
        options = parseOptions(options);
        if (version3 instanceof _SemVer) {
          if (version3.loose === !!options.loose && version3.includePrerelease === !!options.includePrerelease) {
            return version3;
          } else {
            version3 = version3.version;
          }
        } else if (typeof version3 !== "string") {
          throw new TypeError(`Invalid version. Must be a string. Got type "${typeof version3}".`);
        }
        if (version3.length > MAX_LENGTH) {
          throw new TypeError(
            `version is longer than ${MAX_LENGTH} characters`
          );
        }
        debug("SemVer", version3, options);
        this.options = options;
        this.loose = !!options.loose;
        this.includePrerelease = !!options.includePrerelease;
        const m = version3.trim().match(options.loose ? re[t.LOOSE] : re[t.FULL]);
        if (!m) {
          throw new TypeError(`Invalid Version: ${version3}`);
        }
        this.raw = version3;
        this.major = +m[1];
        this.minor = +m[2];
        this.patch = +m[3];
        if (this.major > MAX_SAFE_INTEGER || this.major < 0) {
          throw new TypeError("Invalid major version");
        }
        if (this.minor > MAX_SAFE_INTEGER || this.minor < 0) {
          throw new TypeError("Invalid minor version");
        }
        if (this.patch > MAX_SAFE_INTEGER || this.patch < 0) {
          throw new TypeError("Invalid patch version");
        }
        if (!m[4]) {
          this.prerelease = [];
        } else {
          this.prerelease = m[4].split(".").map((id2) => {
            if (/^[0-9]+$/.test(id2)) {
              const num = +id2;
              if (num >= 0 && num < MAX_SAFE_INTEGER) {
                return num;
              }
            }
            return id2;
          });
        }
        this.build = m[5] ? m[5].split(".") : [];
        this.format();
      }
      format() {
        this.version = `${this.major}.${this.minor}.${this.patch}`;
        if (this.prerelease.length) {
          this.version += `-${this.prerelease.join(".")}`;
        }
        return this.version;
      }
      toString() {
        return this.version;
      }
      compare(other) {
        debug("SemVer.compare", this.version, this.options, other);
        if (!(other instanceof _SemVer)) {
          if (typeof other === "string" && other === this.version) {
            return 0;
          }
          other = new _SemVer(other, this.options);
        }
        if (other.version === this.version) {
          return 0;
        }
        return this.compareMain(other) || this.comparePre(other);
      }
      compareMain(other) {
        if (!(other instanceof _SemVer)) {
          other = new _SemVer(other, this.options);
        }
        if (this.major < other.major) {
          return -1;
        }
        if (this.major > other.major) {
          return 1;
        }
        if (this.minor < other.minor) {
          return -1;
        }
        if (this.minor > other.minor) {
          return 1;
        }
        if (this.patch < other.patch) {
          return -1;
        }
        if (this.patch > other.patch) {
          return 1;
        }
        return 0;
      }
      comparePre(other) {
        if (!(other instanceof _SemVer)) {
          other = new _SemVer(other, this.options);
        }
        if (this.prerelease.length && !other.prerelease.length) {
          return -1;
        } else if (!this.prerelease.length && other.prerelease.length) {
          return 1;
        } else if (!this.prerelease.length && !other.prerelease.length) {
          return 0;
        }
        let i = 0;
        do {
          const a = this.prerelease[i];
          const b = other.prerelease[i];
          debug("prerelease compare", i, a, b);
          if (a === void 0 && b === void 0) {
            return 0;
          } else if (b === void 0) {
            return 1;
          } else if (a === void 0) {
            return -1;
          } else if (a === b) {
            continue;
          } else {
            return compareIdentifiers(a, b);
          }
        } while (++i);
      }
      compareBuild(other) {
        if (!(other instanceof _SemVer)) {
          other = new _SemVer(other, this.options);
        }
        let i = 0;
        do {
          const a = this.build[i];
          const b = other.build[i];
          debug("build compare", i, a, b);
          if (a === void 0 && b === void 0) {
            return 0;
          } else if (b === void 0) {
            return 1;
          } else if (a === void 0) {
            return -1;
          } else if (a === b) {
            continue;
          } else {
            return compareIdentifiers(a, b);
          }
        } while (++i);
      }
      // preminor will bump the version up to the next minor release, and immediately
      // down to pre-release. premajor and prepatch work the same way.
      inc(release, identifier, identifierBase) {
        if (release.startsWith("pre")) {
          if (!identifier && identifierBase === false) {
            throw new Error("invalid increment argument: identifier is empty");
          }
          if (identifier) {
            const match = `-${identifier}`.match(this.options.loose ? re[t.PRERELEASELOOSE] : re[t.PRERELEASE]);
            if (!match || match[1] !== identifier) {
              throw new Error(`invalid identifier: ${identifier}`);
            }
          }
        }
        switch (release) {
          case "premajor":
            this.prerelease.length = 0;
            this.patch = 0;
            this.minor = 0;
            this.major++;
            this.inc("pre", identifier, identifierBase);
            break;
          case "preminor":
            this.prerelease.length = 0;
            this.patch = 0;
            this.minor++;
            this.inc("pre", identifier, identifierBase);
            break;
          case "prepatch":
            this.prerelease.length = 0;
            this.inc("patch", identifier, identifierBase);
            this.inc("pre", identifier, identifierBase);
            break;
          // If the input is a non-prerelease version, this acts the same as
          // prepatch.
          case "prerelease":
            if (this.prerelease.length === 0) {
              this.inc("patch", identifier, identifierBase);
            }
            this.inc("pre", identifier, identifierBase);
            break;
          case "release":
            if (this.prerelease.length === 0) {
              throw new Error(`version ${this.raw} is not a prerelease`);
            }
            this.prerelease.length = 0;
            break;
          case "major":
            if (this.minor !== 0 || this.patch !== 0 || this.prerelease.length === 0) {
              this.major++;
            }
            this.minor = 0;
            this.patch = 0;
            this.prerelease = [];
            break;
          case "minor":
            if (this.patch !== 0 || this.prerelease.length === 0) {
              this.minor++;
            }
            this.patch = 0;
            this.prerelease = [];
            break;
          case "patch":
            if (this.prerelease.length === 0) {
              this.patch++;
            }
            this.prerelease = [];
            break;
          // This probably shouldn't be used publicly.
          // 1.0.0 'pre' would become 1.0.0-0 which is the wrong direction.
          case "pre": {
            const base = Number(identifierBase) ? 1 : 0;
            if (this.prerelease.length === 0) {
              this.prerelease = [base];
            } else {
              let i = this.prerelease.length;
              while (--i >= 0) {
                if (typeof this.prerelease[i] === "number") {
                  this.prerelease[i]++;
                  i = -2;
                }
              }
              if (i === -1) {
                if (identifier === this.prerelease.join(".") && identifierBase === false) {
                  throw new Error("invalid increment argument: identifier already exists");
                }
                this.prerelease.push(base);
              }
            }
            if (identifier) {
              let prerelease = [identifier, base];
              if (identifierBase === false) {
                prerelease = [identifier];
              }
              if (isPrereleaseIdentifier(this.prerelease, identifier)) {
                const prereleaseBase = this.prerelease[identifier.split(".").length];
                if (isNaN(prereleaseBase)) {
                  this.prerelease = prerelease;
                }
              } else {
                this.prerelease = prerelease;
              }
            }
            break;
          }
          default:
            throw new Error(`invalid increment argument: ${release}`);
        }
        this.raw = this.format();
        if (this.build.length) {
          this.raw += `+${this.build.join(".")}`;
        }
        return this;
      }
    };
    module2.exports = SemVer;
  }
});

// ../hub/node_modules/semver/functions/parse.js
var require_parse = __commonJS({
  "../hub/node_modules/semver/functions/parse.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var parse = (version3, options, throwErrors = false) => {
      if (version3 instanceof SemVer) {
        return version3;
      }
      try {
        return new SemVer(version3, options);
      } catch (er) {
        if (!throwErrors) {
          return null;
        }
        throw er;
      }
    };
    module2.exports = parse;
  }
});

// ../hub/node_modules/semver/functions/valid.js
var require_valid = __commonJS({
  "../hub/node_modules/semver/functions/valid.js"(exports2, module2) {
    "use strict";
    var parse = require_parse();
    var valid4 = (version3, options) => {
      const v = parse(version3, options);
      return v ? v.version : null;
    };
    module2.exports = valid4;
  }
});

// ../hub/node_modules/semver/functions/clean.js
var require_clean = __commonJS({
  "../hub/node_modules/semver/functions/clean.js"(exports2, module2) {
    "use strict";
    var parse = require_parse();
    var clean = (version3, options) => {
      const s = parse(version3.trim().replace(/^[=v]+/, ""), options);
      return s ? s.version : null;
    };
    module2.exports = clean;
  }
});

// ../hub/node_modules/semver/functions/inc.js
var require_inc = __commonJS({
  "../hub/node_modules/semver/functions/inc.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var inc = (version3, release, options, identifier, identifierBase) => {
      if (typeof options === "string") {
        identifierBase = identifier;
        identifier = options;
        options = void 0;
      }
      try {
        return new SemVer(
          version3 instanceof SemVer ? version3.version : version3,
          options
        ).inc(release, identifier, identifierBase).version;
      } catch (er) {
        return null;
      }
    };
    module2.exports = inc;
  }
});

// ../hub/node_modules/semver/functions/diff.js
var require_diff = __commonJS({
  "../hub/node_modules/semver/functions/diff.js"(exports2, module2) {
    "use strict";
    var parse = require_parse();
    var diff = (version1, version22) => {
      const v1 = parse(version1, null, true);
      const v2 = parse(version22, null, true);
      const comparison = v1.compare(v2);
      if (comparison === 0) {
        return null;
      }
      const v1Higher = comparison > 0;
      const highVersion = v1Higher ? v1 : v2;
      const lowVersion = v1Higher ? v2 : v1;
      const highHasPre = !!highVersion.prerelease.length;
      const lowHasPre = !!lowVersion.prerelease.length;
      if (lowHasPre && !highHasPre) {
        if (!lowVersion.patch && !lowVersion.minor) {
          return "major";
        }
        if (lowVersion.compareMain(highVersion) === 0) {
          if (lowVersion.minor && !lowVersion.patch) {
            return "minor";
          }
          return "patch";
        }
      }
      const prefix2 = highHasPre ? "pre" : "";
      if (v1.major !== v2.major) {
        return prefix2 + "major";
      }
      if (v1.minor !== v2.minor) {
        return prefix2 + "minor";
      }
      if (v1.patch !== v2.patch) {
        return prefix2 + "patch";
      }
      return "prerelease";
    };
    module2.exports = diff;
  }
});

// ../hub/node_modules/semver/functions/major.js
var require_major = __commonJS({
  "../hub/node_modules/semver/functions/major.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var major = (a, loose) => new SemVer(a, loose).major;
    module2.exports = major;
  }
});

// ../hub/node_modules/semver/functions/minor.js
var require_minor = __commonJS({
  "../hub/node_modules/semver/functions/minor.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var minor = (a, loose) => new SemVer(a, loose).minor;
    module2.exports = minor;
  }
});

// ../hub/node_modules/semver/functions/patch.js
var require_patch = __commonJS({
  "../hub/node_modules/semver/functions/patch.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var patch = (a, loose) => new SemVer(a, loose).patch;
    module2.exports = patch;
  }
});

// ../hub/node_modules/semver/functions/prerelease.js
var require_prerelease = __commonJS({
  "../hub/node_modules/semver/functions/prerelease.js"(exports2, module2) {
    "use strict";
    var parse = require_parse();
    var prerelease = (version3, options) => {
      const parsed = parse(version3, options);
      return parsed && parsed.prerelease.length ? parsed.prerelease : null;
    };
    module2.exports = prerelease;
  }
});

// ../hub/node_modules/semver/functions/compare.js
var require_compare = __commonJS({
  "../hub/node_modules/semver/functions/compare.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var compare3 = (a, b, loose) => new SemVer(a, loose).compare(new SemVer(b, loose));
    module2.exports = compare3;
  }
});

// ../hub/node_modules/semver/functions/rcompare.js
var require_rcompare = __commonJS({
  "../hub/node_modules/semver/functions/rcompare.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var rcompare = (a, b, loose) => compare3(b, a, loose);
    module2.exports = rcompare;
  }
});

// ../hub/node_modules/semver/functions/compare-loose.js
var require_compare_loose = __commonJS({
  "../hub/node_modules/semver/functions/compare-loose.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var compareLoose = (a, b) => compare3(a, b, true);
    module2.exports = compareLoose;
  }
});

// ../hub/node_modules/semver/functions/compare-build.js
var require_compare_build = __commonJS({
  "../hub/node_modules/semver/functions/compare-build.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var compareBuild = (a, b, loose) => {
      const versionA = new SemVer(a, loose);
      const versionB = new SemVer(b, loose);
      return versionA.compare(versionB) || versionA.compareBuild(versionB);
    };
    module2.exports = compareBuild;
  }
});

// ../hub/node_modules/semver/functions/sort.js
var require_sort = __commonJS({
  "../hub/node_modules/semver/functions/sort.js"(exports2, module2) {
    "use strict";
    var compareBuild = require_compare_build();
    var sort = (list, loose) => list.sort((a, b) => compareBuild(a, b, loose));
    module2.exports = sort;
  }
});

// ../hub/node_modules/semver/functions/rsort.js
var require_rsort = __commonJS({
  "../hub/node_modules/semver/functions/rsort.js"(exports2, module2) {
    "use strict";
    var compareBuild = require_compare_build();
    var rsort = (list, loose) => list.sort((a, b) => compareBuild(b, a, loose));
    module2.exports = rsort;
  }
});

// ../hub/node_modules/semver/functions/gt.js
var require_gt = __commonJS({
  "../hub/node_modules/semver/functions/gt.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var gt2 = (a, b, loose) => compare3(a, b, loose) > 0;
    module2.exports = gt2;
  }
});

// ../hub/node_modules/semver/functions/lt.js
var require_lt = __commonJS({
  "../hub/node_modules/semver/functions/lt.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var lt = (a, b, loose) => compare3(a, b, loose) < 0;
    module2.exports = lt;
  }
});

// ../hub/node_modules/semver/functions/eq.js
var require_eq = __commonJS({
  "../hub/node_modules/semver/functions/eq.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var eq = (a, b, loose) => compare3(a, b, loose) === 0;
    module2.exports = eq;
  }
});

// ../hub/node_modules/semver/functions/neq.js
var require_neq = __commonJS({
  "../hub/node_modules/semver/functions/neq.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var neq = (a, b, loose) => compare3(a, b, loose) !== 0;
    module2.exports = neq;
  }
});

// ../hub/node_modules/semver/functions/gte.js
var require_gte = __commonJS({
  "../hub/node_modules/semver/functions/gte.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var gte = (a, b, loose) => compare3(a, b, loose) >= 0;
    module2.exports = gte;
  }
});

// ../hub/node_modules/semver/functions/lte.js
var require_lte = __commonJS({
  "../hub/node_modules/semver/functions/lte.js"(exports2, module2) {
    "use strict";
    var compare3 = require_compare();
    var lte = (a, b, loose) => compare3(a, b, loose) <= 0;
    module2.exports = lte;
  }
});

// ../hub/node_modules/semver/functions/cmp.js
var require_cmp = __commonJS({
  "../hub/node_modules/semver/functions/cmp.js"(exports2, module2) {
    "use strict";
    var eq = require_eq();
    var neq = require_neq();
    var gt2 = require_gt();
    var gte = require_gte();
    var lt = require_lt();
    var lte = require_lte();
    var cmp = (a, op, b, loose) => {
      switch (op) {
        case "===":
          if (typeof a === "object") {
            a = a.version;
          }
          if (typeof b === "object") {
            b = b.version;
          }
          return a === b;
        case "!==":
          if (typeof a === "object") {
            a = a.version;
          }
          if (typeof b === "object") {
            b = b.version;
          }
          return a !== b;
        case "":
        case "=":
        case "==":
          return eq(a, b, loose);
        case "!=":
          return neq(a, b, loose);
        case ">":
          return gt2(a, b, loose);
        case ">=":
          return gte(a, b, loose);
        case "<":
          return lt(a, b, loose);
        case "<=":
          return lte(a, b, loose);
        default:
          throw new TypeError(`Invalid operator: ${op}`);
      }
    };
    module2.exports = cmp;
  }
});

// ../hub/node_modules/semver/functions/coerce.js
var require_coerce = __commonJS({
  "../hub/node_modules/semver/functions/coerce.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var parse = require_parse();
    var { safeRe: re, t } = require_re();
    var coerce = (version3, options) => {
      if (version3 instanceof SemVer) {
        return version3;
      }
      if (typeof version3 === "number") {
        version3 = String(version3);
      }
      if (typeof version3 !== "string") {
        return null;
      }
      options = options || {};
      let match = null;
      if (!options.rtl) {
        match = version3.match(options.includePrerelease ? re[t.COERCEFULL] : re[t.COERCE]);
      } else {
        const coerceRtlRegex = options.includePrerelease ? re[t.COERCERTLFULL] : re[t.COERCERTL];
        let next;
        while ((next = coerceRtlRegex.exec(version3)) && (!match || match.index + match[0].length !== version3.length)) {
          if (!match || next.index + next[0].length !== match.index + match[0].length) {
            match = next;
          }
          coerceRtlRegex.lastIndex = next.index + next[1].length + next[2].length;
        }
        coerceRtlRegex.lastIndex = -1;
      }
      if (match === null) {
        return null;
      }
      const major = match[2];
      const minor = match[3] || "0";
      const patch = match[4] || "0";
      const prerelease = options.includePrerelease && match[5] ? `-${match[5]}` : "";
      const build = options.includePrerelease && match[6] ? `+${match[6]}` : "";
      return parse(`${major}.${minor}.${patch}${prerelease}${build}`, options);
    };
    module2.exports = coerce;
  }
});

// ../hub/node_modules/semver/functions/truncate.js
var require_truncate = __commonJS({
  "../hub/node_modules/semver/functions/truncate.js"(exports2, module2) {
    "use strict";
    var parse = require_parse();
    var constants2 = require_constants();
    var SemVer = require_semver();
    var truncate = (version3, truncation, options) => {
      if (!constants2.RELEASE_TYPES.includes(truncation)) {
        return null;
      }
      const clonedVersion = cloneInputVersion(version3, options);
      return clonedVersion && doTruncation(clonedVersion, truncation);
    };
    var cloneInputVersion = (version3, options) => {
      const versionStringToParse = version3 instanceof SemVer ? version3.version : version3;
      return parse(versionStringToParse, options);
    };
    var doTruncation = (version3, truncation) => {
      if (isPrerelease(truncation)) {
        return version3.version;
      }
      version3.prerelease = [];
      switch (truncation) {
        case "major":
          version3.minor = 0;
          version3.patch = 0;
          break;
        case "minor":
          version3.patch = 0;
          break;
      }
      return version3.format();
    };
    var isPrerelease = (type) => {
      return type.startsWith("pre");
    };
    module2.exports = truncate;
  }
});

// ../hub/node_modules/semver/internal/lrucache.js
var require_lrucache = __commonJS({
  "../hub/node_modules/semver/internal/lrucache.js"(exports2, module2) {
    "use strict";
    var LRUCache = class {
      constructor() {
        this.max = 1e3;
        this.map = /* @__PURE__ */ new Map();
      }
      get(key) {
        const value = this.map.get(key);
        if (value === void 0) {
          return void 0;
        } else {
          this.map.delete(key);
          this.map.set(key, value);
          return value;
        }
      }
      delete(key) {
        return this.map.delete(key);
      }
      set(key, value) {
        const deleted = this.delete(key);
        if (!deleted && value !== void 0) {
          if (this.map.size >= this.max) {
            const firstKey = this.map.keys().next().value;
            this.delete(firstKey);
          }
          this.map.set(key, value);
        }
        return this;
      }
    };
    module2.exports = LRUCache;
  }
});

// ../hub/node_modules/semver/classes/range.js
var require_range = __commonJS({
  "../hub/node_modules/semver/classes/range.js"(exports2, module2) {
    "use strict";
    var SPACE_CHARACTERS = /\s+/g;
    var Range = class _Range {
      constructor(range, options) {
        options = parseOptions(options);
        if (range instanceof _Range) {
          if (range.loose === !!options.loose && range.includePrerelease === !!options.includePrerelease) {
            return range;
          } else {
            return new _Range(range.raw, options);
          }
        }
        if (range instanceof Comparator) {
          this.raw = range.value;
          this.set = [[range]];
          this.formatted = void 0;
          return this;
        }
        this.options = options;
        this.loose = !!options.loose;
        this.includePrerelease = !!options.includePrerelease;
        this.raw = range.trim().replace(SPACE_CHARACTERS, " ");
        this.set = this.raw.split("||").map((r) => this.parseRange(r.trim())).filter((c) => c.length);
        if (!this.set.length) {
          throw new TypeError(`Invalid SemVer Range: ${this.raw}`);
        }
        if (this.set.length > 1) {
          const first = this.set[0];
          this.set = this.set.filter((c) => !isNullSet(c[0]));
          if (this.set.length === 0) {
            this.set = [first];
          } else if (this.set.length > 1) {
            for (const c of this.set) {
              if (c.length === 1 && isAny(c[0])) {
                this.set = [c];
                break;
              }
            }
          }
        }
        this.formatted = void 0;
      }
      get range() {
        if (this.formatted === void 0) {
          this.formatted = "";
          for (let i = 0; i < this.set.length; i++) {
            if (i > 0) {
              this.formatted += "||";
            }
            const comps = this.set[i];
            for (let k = 0; k < comps.length; k++) {
              if (k > 0) {
                this.formatted += " ";
              }
              this.formatted += comps[k].toString().trim();
            }
          }
        }
        return this.formatted;
      }
      format() {
        return this.range;
      }
      toString() {
        return this.range;
      }
      parseRange(range) {
        range = range.replace(BUILDSTRIPRE, "");
        const memoOpts = (this.options.includePrerelease && FLAG_INCLUDE_PRERELEASE) | (this.options.loose && FLAG_LOOSE);
        const memoKey = memoOpts + ":" + range;
        const cached = cache.get(memoKey);
        if (cached) {
          return cached;
        }
        const loose = this.options.loose;
        const hr = loose ? re[t.HYPHENRANGELOOSE] : re[t.HYPHENRANGE];
        range = range.replace(hr, hyphenReplace(this.options.includePrerelease));
        debug("hyphen replace", range);
        range = range.replace(re[t.COMPARATORTRIM], comparatorTrimReplace);
        debug("comparator trim", range);
        range = range.replace(re[t.TILDETRIM], tildeTrimReplace);
        debug("tilde trim", range);
        range = range.replace(re[t.CARETTRIM], caretTrimReplace);
        debug("caret trim", range);
        let rangeList = range.split(" ").map((comp) => parseComparator(comp, this.options)).join(" ").split(/\s+/).map((comp) => replaceGTE0(comp, this.options));
        if (loose) {
          rangeList = rangeList.filter((comp) => {
            debug("loose invalid filter", comp, this.options);
            return !!comp.match(re[t.COMPARATORLOOSE]);
          });
        }
        debug("range list", rangeList);
        const rangeMap = /* @__PURE__ */ new Map();
        const comparators = rangeList.map((comp) => new Comparator(comp, this.options));
        for (const comp of comparators) {
          if (isNullSet(comp)) {
            return [comp];
          }
          rangeMap.set(comp.value, comp);
        }
        if (rangeMap.size > 1 && rangeMap.has("")) {
          rangeMap.delete("");
        }
        const result = [...rangeMap.values()];
        cache.set(memoKey, result);
        return result;
      }
      intersects(range, options) {
        if (!(range instanceof _Range)) {
          throw new TypeError("a Range is required");
        }
        return this.set.some((thisComparators) => {
          return isSatisfiable(thisComparators, options) && range.set.some((rangeComparators) => {
            return isSatisfiable(rangeComparators, options) && thisComparators.every((thisComparator) => {
              return rangeComparators.every((rangeComparator) => {
                return thisComparator.intersects(rangeComparator, options);
              });
            });
          });
        });
      }
      // if ANY of the sets match ALL of its comparators, then pass
      test(version3) {
        if (!version3) {
          return false;
        }
        if (typeof version3 === "string") {
          try {
            version3 = new SemVer(version3, this.options);
          } catch (er) {
            return false;
          }
        }
        for (let i = 0; i < this.set.length; i++) {
          if (testSet(this.set[i], version3, this.options)) {
            return true;
          }
        }
        return false;
      }
    };
    module2.exports = Range;
    var LRU = require_lrucache();
    var cache = new LRU();
    var parseOptions = require_parse_options();
    var Comparator = require_comparator();
    var debug = require_debug();
    var SemVer = require_semver();
    var {
      safeRe: re,
      src,
      t,
      comparatorTrimReplace,
      tildeTrimReplace,
      caretTrimReplace
    } = require_re();
    var { FLAG_INCLUDE_PRERELEASE, FLAG_LOOSE } = require_constants();
    var BUILDSTRIPRE = new RegExp(src[t.BUILD], "g");
    var isNullSet = (c) => c.value === "<0.0.0-0";
    var isAny = (c) => c.value === "";
    var isSatisfiable = (comparators, options) => {
      let result = true;
      const remainingComparators = comparators.slice();
      let testComparator = remainingComparators.pop();
      while (result && remainingComparators.length) {
        result = remainingComparators.every((otherComparator) => {
          return testComparator.intersects(otherComparator, options);
        });
        testComparator = remainingComparators.pop();
      }
      return result;
    };
    var parseComparator = (comp, options) => {
      comp = comp.replace(re[t.BUILD], "");
      debug("comp", comp, options);
      comp = replaceCarets(comp, options);
      debug("caret", comp);
      comp = replaceTildes(comp, options);
      debug("tildes", comp);
      comp = replaceXRanges(comp, options);
      debug("xrange", comp);
      comp = replaceStars(comp, options);
      debug("stars", comp);
      return comp;
    };
    var isX = (id2) => !id2 || id2.toLowerCase() === "x" || id2 === "*";
    var invalidXRangeOrder = (M, m, p) => isX(M) && !isX(m) || isX(m) && p && !isX(p);
    var replaceTildes = (comp, options) => {
      return comp.trim().split(/\s+/).map((c) => replaceTilde(c, options)).join(" ");
    };
    var replaceTilde = (comp, options) => {
      const r = options.loose ? re[t.TILDELOOSE] : re[t.TILDE];
      const z = options.includePrerelease ? "-0" : "";
      return comp.replace(r, (_, M, m, p, pr) => {
        debug("tilde", comp, _, M, m, p, pr);
        let ret;
        if (isX(M)) {
          ret = "";
        } else if (isX(m)) {
          ret = `>=${M}.0.0${z} <${+M + 1}.0.0-0`;
        } else if (isX(p)) {
          ret = `>=${M}.${m}.0${z} <${M}.${+m + 1}.0-0`;
        } else if (pr) {
          debug("replaceTilde pr", pr);
          ret = `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`;
        } else {
          ret = `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`;
        }
        debug("tilde return", ret);
        return ret;
      });
    };
    var replaceCarets = (comp, options) => {
      return comp.trim().split(/\s+/).map((c) => replaceCaret(c, options)).join(" ");
    };
    var replaceCaret = (comp, options) => {
      debug("caret", comp, options);
      const r = options.loose ? re[t.CARETLOOSE] : re[t.CARET];
      const z = options.includePrerelease ? "-0" : "";
      return comp.replace(r, (_, M, m, p, pr) => {
        debug("caret", comp, _, M, m, p, pr);
        let ret;
        if (isX(M)) {
          ret = "";
        } else if (isX(m)) {
          ret = `>=${M}.0.0${z} <${+M + 1}.0.0-0`;
        } else if (isX(p)) {
          if (M === "0") {
            ret = `>=${M}.${m}.0${z} <${M}.${+m + 1}.0-0`;
          } else {
            ret = `>=${M}.${m}.0${z} <${+M + 1}.0.0-0`;
          }
        } else if (pr) {
          debug("replaceCaret pr", pr);
          if (M === "0") {
            if (m === "0") {
              ret = `>=${M}.${m}.${p}-${pr} <${M}.${m}.${+p + 1}-0`;
            } else {
              ret = `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`;
            }
          } else {
            ret = `>=${M}.${m}.${p}-${pr} <${+M + 1}.0.0-0`;
          }
        } else {
          debug("no pr");
          if (M === "0") {
            if (m === "0") {
              ret = `>=${M}.${m}.${p} <${M}.${m}.${+p + 1}-0`;
            } else {
              ret = `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`;
            }
          } else {
            ret = `>=${M}.${m}.${p} <${+M + 1}.0.0-0`;
          }
        }
        debug("caret return", ret);
        return ret;
      });
    };
    var replaceXRanges = (comp, options) => {
      debug("replaceXRanges", comp, options);
      return comp.split(/\s+/).map((c) => replaceXRange(c, options)).join(" ");
    };
    var replaceXRange = (comp, options) => {
      comp = comp.trim();
      const r = options.loose ? re[t.XRANGELOOSE] : re[t.XRANGE];
      return comp.replace(r, (ret, gtlt, M, m, p, pr) => {
        debug("xRange", comp, ret, gtlt, M, m, p, pr);
        if (invalidXRangeOrder(M, m, p)) {
          return comp;
        }
        const xM = isX(M);
        const xm = xM || isX(m);
        const xp = xm || isX(p);
        const anyX = xp;
        if (gtlt === "=" && anyX) {
          gtlt = "";
        }
        pr = options.includePrerelease ? "-0" : "";
        if (xM) {
          if (gtlt === ">" || gtlt === "<") {
            ret = "<0.0.0-0";
          } else {
            ret = "*";
          }
        } else if (gtlt && anyX) {
          if (xm) {
            m = 0;
          }
          p = 0;
          if (gtlt === ">") {
            gtlt = ">=";
            if (xm) {
              M = +M + 1;
              m = 0;
              p = 0;
            } else {
              m = +m + 1;
              p = 0;
            }
          } else if (gtlt === "<=") {
            gtlt = "<";
            if (xm) {
              M = +M + 1;
            } else {
              m = +m + 1;
            }
          }
          if (gtlt === "<") {
            pr = "-0";
          }
          ret = `${gtlt + M}.${m}.${p}${pr}`;
        } else if (xm) {
          ret = `>=${M}.0.0${pr} <${+M + 1}.0.0-0`;
        } else if (xp) {
          ret = `>=${M}.${m}.0${pr} <${M}.${+m + 1}.0-0`;
        }
        debug("xRange return", ret);
        return ret;
      });
    };
    var replaceStars = (comp, options) => {
      debug("replaceStars", comp, options);
      return comp.trim().replace(re[t.STAR], "");
    };
    var replaceGTE0 = (comp, options) => {
      debug("replaceGTE0", comp, options);
      return comp.trim().replace(re[options.includePrerelease ? t.GTE0PRE : t.GTE0], "");
    };
    var hyphenReplace = (incPr) => ($0, from, fM, fm, fp, fpr, fb, to, tM, tm, tp, tpr) => {
      if (isX(fM)) {
        from = "";
      } else if (isX(fm)) {
        from = `>=${fM}.0.0${incPr ? "-0" : ""}`;
      } else if (isX(fp)) {
        from = `>=${fM}.${fm}.0${incPr ? "-0" : ""}`;
      } else if (fpr) {
        from = `>=${from}`;
      } else {
        from = `>=${from}${incPr ? "-0" : ""}`;
      }
      if (isX(tM)) {
        to = "";
      } else if (isX(tm)) {
        to = `<${+tM + 1}.0.0-0`;
      } else if (isX(tp)) {
        to = `<${tM}.${+tm + 1}.0-0`;
      } else if (tpr) {
        to = `<=${tM}.${tm}.${tp}-${tpr}`;
      } else if (incPr) {
        to = `<${tM}.${tm}.${+tp + 1}-0`;
      } else {
        to = `<=${to}`;
      }
      return `${from} ${to}`.trim();
    };
    var testSet = (set, version3, options) => {
      for (let i = 0; i < set.length; i++) {
        if (!set[i].test(version3)) {
          return false;
        }
      }
      if (version3.prerelease.length && !options.includePrerelease) {
        for (let i = 0; i < set.length; i++) {
          debug(set[i].semver);
          if (set[i].semver === Comparator.ANY) {
            continue;
          }
          if (set[i].semver.prerelease.length > 0) {
            const allowed = set[i].semver;
            if (allowed.major === version3.major && allowed.minor === version3.minor && allowed.patch === version3.patch) {
              return true;
            }
          }
        }
        return false;
      }
      return true;
    };
  }
});

// ../hub/node_modules/semver/classes/comparator.js
var require_comparator = __commonJS({
  "../hub/node_modules/semver/classes/comparator.js"(exports2, module2) {
    "use strict";
    var ANY = /* @__PURE__ */ Symbol("SemVer ANY");
    var Comparator = class _Comparator {
      static get ANY() {
        return ANY;
      }
      constructor(comp, options) {
        options = parseOptions(options);
        if (comp instanceof _Comparator) {
          if (comp.loose === !!options.loose) {
            return comp;
          } else {
            comp = comp.value;
          }
        }
        comp = comp.trim().split(/\s+/).join(" ");
        debug("comparator", comp, options);
        this.options = options;
        this.loose = !!options.loose;
        this.parse(comp);
        if (this.semver === ANY) {
          this.value = "";
        } else {
          this.value = this.operator + this.semver.version;
        }
        debug("comp", this);
      }
      parse(comp) {
        const r = this.options.loose ? re[t.COMPARATORLOOSE] : re[t.COMPARATOR];
        const m = comp.match(r);
        if (!m) {
          throw new TypeError(`Invalid comparator: ${comp}`);
        }
        this.operator = m[1] !== void 0 ? m[1] : "";
        if (this.operator === "=") {
          this.operator = "";
        }
        if (!m[2]) {
          this.semver = ANY;
        } else {
          this.semver = new SemVer(m[2], this.options.loose);
        }
      }
      toString() {
        return this.value;
      }
      test(version3) {
        debug("Comparator.test", version3, this.options.loose);
        if (this.semver === ANY || version3 === ANY) {
          return true;
        }
        if (typeof version3 === "string") {
          try {
            version3 = new SemVer(version3, this.options);
          } catch (er) {
            return false;
          }
        }
        return cmp(version3, this.operator, this.semver, this.options);
      }
      intersects(comp, options) {
        if (!(comp instanceof _Comparator)) {
          throw new TypeError("a Comparator is required");
        }
        if (this.operator === "") {
          if (this.value === "") {
            return true;
          }
          return new Range(comp.value, options).test(this.value);
        } else if (comp.operator === "") {
          if (comp.value === "") {
            return true;
          }
          return new Range(this.value, options).test(comp.semver);
        }
        options = parseOptions(options);
        if (options.includePrerelease && (this.value === "<0.0.0-0" || comp.value === "<0.0.0-0")) {
          return false;
        }
        if (!options.includePrerelease && (this.value.startsWith("<0.0.0") || comp.value.startsWith("<0.0.0"))) {
          return false;
        }
        if (this.operator.startsWith(">") && comp.operator.startsWith(">")) {
          return true;
        }
        if (this.operator.startsWith("<") && comp.operator.startsWith("<")) {
          return true;
        }
        if (this.semver.version === comp.semver.version && this.operator.includes("=") && comp.operator.includes("=")) {
          return true;
        }
        if (cmp(this.semver, "<", comp.semver, options) && this.operator.startsWith(">") && comp.operator.startsWith("<")) {
          return true;
        }
        if (cmp(this.semver, ">", comp.semver, options) && this.operator.startsWith("<") && comp.operator.startsWith(">")) {
          return true;
        }
        return false;
      }
    };
    module2.exports = Comparator;
    var parseOptions = require_parse_options();
    var { safeRe: re, t } = require_re();
    var cmp = require_cmp();
    var debug = require_debug();
    var SemVer = require_semver();
    var Range = require_range();
  }
});

// ../hub/node_modules/semver/functions/satisfies.js
var require_satisfies = __commonJS({
  "../hub/node_modules/semver/functions/satisfies.js"(exports2, module2) {
    "use strict";
    var Range = require_range();
    var satisfies = (version3, range, options) => {
      try {
        range = new Range(range, options);
      } catch (er) {
        return false;
      }
      return range.test(version3);
    };
    module2.exports = satisfies;
  }
});

// ../hub/node_modules/semver/ranges/to-comparators.js
var require_to_comparators = __commonJS({
  "../hub/node_modules/semver/ranges/to-comparators.js"(exports2, module2) {
    "use strict";
    var Range = require_range();
    var toComparators = (range, options) => new Range(range, options).set.map((comp) => comp.map((c) => c.value).join(" ").trim().split(" "));
    module2.exports = toComparators;
  }
});

// ../hub/node_modules/semver/ranges/max-satisfying.js
var require_max_satisfying = __commonJS({
  "../hub/node_modules/semver/ranges/max-satisfying.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var Range = require_range();
    var maxSatisfying = (versions, range, options) => {
      let max = null;
      let maxSV = null;
      let rangeObj = null;
      try {
        rangeObj = new Range(range, options);
      } catch (er) {
        return null;
      }
      versions.forEach((v) => {
        if (rangeObj.test(v)) {
          if (!max || maxSV.compare(v) === -1) {
            max = v;
            maxSV = new SemVer(max, options);
          }
        }
      });
      return max;
    };
    module2.exports = maxSatisfying;
  }
});

// ../hub/node_modules/semver/ranges/min-satisfying.js
var require_min_satisfying = __commonJS({
  "../hub/node_modules/semver/ranges/min-satisfying.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var Range = require_range();
    var minSatisfying = (versions, range, options) => {
      let min = null;
      let minSV = null;
      let rangeObj = null;
      try {
        rangeObj = new Range(range, options);
      } catch (er) {
        return null;
      }
      versions.forEach((v) => {
        if (rangeObj.test(v)) {
          if (!min || minSV.compare(v) === 1) {
            min = v;
            minSV = new SemVer(min, options);
          }
        }
      });
      return min;
    };
    module2.exports = minSatisfying;
  }
});

// ../hub/node_modules/semver/ranges/min-version.js
var require_min_version = __commonJS({
  "../hub/node_modules/semver/ranges/min-version.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var Range = require_range();
    var gt2 = require_gt();
    var minVersion = (range, loose) => {
      range = new Range(range, loose);
      let minver = new SemVer("0.0.0");
      if (range.test(minver)) {
        return minver;
      }
      minver = new SemVer("0.0.0-0");
      if (range.test(minver)) {
        return minver;
      }
      minver = null;
      for (let i = 0; i < range.set.length; ++i) {
        const comparators = range.set[i];
        let setMin = null;
        comparators.forEach((comparator) => {
          const compver = new SemVer(comparator.semver.version);
          switch (comparator.operator) {
            case ">":
              if (compver.prerelease.length === 0) {
                compver.patch++;
              } else {
                compver.prerelease.push(0);
              }
              compver.raw = compver.format();
            /* fallthrough */
            case "":
            case ">=":
              if (!setMin || gt2(compver, setMin)) {
                setMin = compver;
              }
              break;
            case "<":
            case "<=":
              break;
            /* istanbul ignore next */
            default:
              throw new Error(`Unexpected operation: ${comparator.operator}`);
          }
        });
        if (setMin && (!minver || gt2(minver, setMin))) {
          minver = setMin;
        }
      }
      if (minver && range.test(minver)) {
        return minver;
      }
      return null;
    };
    module2.exports = minVersion;
  }
});

// ../hub/node_modules/semver/ranges/valid.js
var require_valid2 = __commonJS({
  "../hub/node_modules/semver/ranges/valid.js"(exports2, module2) {
    "use strict";
    var Range = require_range();
    var validRange = (range, options) => {
      try {
        return new Range(range, options).range || "*";
      } catch (er) {
        return null;
      }
    };
    module2.exports = validRange;
  }
});

// ../hub/node_modules/semver/ranges/outside.js
var require_outside = __commonJS({
  "../hub/node_modules/semver/ranges/outside.js"(exports2, module2) {
    "use strict";
    var SemVer = require_semver();
    var Comparator = require_comparator();
    var { ANY } = Comparator;
    var Range = require_range();
    var satisfies = require_satisfies();
    var gt2 = require_gt();
    var lt = require_lt();
    var lte = require_lte();
    var gte = require_gte();
    var outside = (version3, range, hilo, options) => {
      version3 = new SemVer(version3, options);
      range = new Range(range, options);
      let gtfn, ltefn, ltfn, comp, ecomp;
      switch (hilo) {
        case ">":
          gtfn = gt2;
          ltefn = lte;
          ltfn = lt;
          comp = ">";
          ecomp = ">=";
          break;
        case "<":
          gtfn = lt;
          ltefn = gte;
          ltfn = gt2;
          comp = "<";
          ecomp = "<=";
          break;
        default:
          throw new TypeError('Must provide a hilo val of "<" or ">"');
      }
      if (satisfies(version3, range, options)) {
        return false;
      }
      for (let i = 0; i < range.set.length; ++i) {
        const comparators = range.set[i];
        let high = null;
        let low = null;
        comparators.forEach((comparator) => {
          if (comparator.semver === ANY) {
            comparator = new Comparator(">=0.0.0");
          }
          high = high || comparator;
          low = low || comparator;
          if (gtfn(comparator.semver, high.semver, options)) {
            high = comparator;
          } else if (ltfn(comparator.semver, low.semver, options)) {
            low = comparator;
          }
        });
        if (high.operator === comp || high.operator === ecomp) {
          return false;
        }
        if ((!low.operator || low.operator === comp) && ltefn(version3, low.semver)) {
          return false;
        } else if (low.operator === ecomp && ltfn(version3, low.semver)) {
          return false;
        }
      }
      return true;
    };
    module2.exports = outside;
  }
});

// ../hub/node_modules/semver/ranges/gtr.js
var require_gtr = __commonJS({
  "../hub/node_modules/semver/ranges/gtr.js"(exports2, module2) {
    "use strict";
    var outside = require_outside();
    var gtr = (version3, range, options) => outside(version3, range, ">", options);
    module2.exports = gtr;
  }
});

// ../hub/node_modules/semver/ranges/ltr.js
var require_ltr = __commonJS({
  "../hub/node_modules/semver/ranges/ltr.js"(exports2, module2) {
    "use strict";
    var outside = require_outside();
    var ltr = (version3, range, options) => outside(version3, range, "<", options);
    module2.exports = ltr;
  }
});

// ../hub/node_modules/semver/ranges/intersects.js
var require_intersects = __commonJS({
  "../hub/node_modules/semver/ranges/intersects.js"(exports2, module2) {
    "use strict";
    var Range = require_range();
    var intersects = (r1, r2, options) => {
      r1 = new Range(r1, options);
      r2 = new Range(r2, options);
      return r1.intersects(r2, options);
    };
    module2.exports = intersects;
  }
});

// ../hub/node_modules/semver/ranges/simplify.js
var require_simplify = __commonJS({
  "../hub/node_modules/semver/ranges/simplify.js"(exports2, module2) {
    "use strict";
    var satisfies = require_satisfies();
    var compare3 = require_compare();
    module2.exports = (versions, range, options) => {
      const set = [];
      let first = null;
      let prev = null;
      const v = versions.sort((a, b) => compare3(a, b, options));
      for (const version3 of v) {
        const included = satisfies(version3, range, options);
        if (included) {
          prev = version3;
          if (!first) {
            first = version3;
          }
        } else {
          if (prev) {
            set.push([first, prev]);
          }
          prev = null;
          first = null;
        }
      }
      if (first) {
        set.push([first, null]);
      }
      const ranges = [];
      for (const [min, max] of set) {
        if (min === max) {
          ranges.push(min);
        } else if (!max && min === v[0]) {
          ranges.push("*");
        } else if (!max) {
          ranges.push(`>=${min}`);
        } else if (min === v[0]) {
          ranges.push(`<=${max}`);
        } else {
          ranges.push(`${min} - ${max}`);
        }
      }
      const simplified = ranges.join(" || ");
      const original = typeof range.raw === "string" ? range.raw : String(range);
      return simplified.length < original.length ? simplified : range;
    };
  }
});

// ../hub/node_modules/semver/ranges/subset.js
var require_subset = __commonJS({
  "../hub/node_modules/semver/ranges/subset.js"(exports2, module2) {
    "use strict";
    var Range = require_range();
    var Comparator = require_comparator();
    var { ANY } = Comparator;
    var satisfies = require_satisfies();
    var compare3 = require_compare();
    var subset = (sub, dom, options = {}) => {
      if (sub === dom) {
        return true;
      }
      sub = new Range(sub, options);
      dom = new Range(dom, options);
      let sawNonNull = false;
      OUTER: for (const simpleSub of sub.set) {
        for (const simpleDom of dom.set) {
          const isSub = simpleSubset(simpleSub, simpleDom, options);
          sawNonNull = sawNonNull || isSub !== null;
          if (isSub) {
            continue OUTER;
          }
        }
        if (sawNonNull) {
          return false;
        }
      }
      return true;
    };
    var minimumVersionWithPreRelease = [new Comparator(">=0.0.0-0")];
    var minimumVersion = [new Comparator(">=0.0.0")];
    var simpleSubset = (sub, dom, options) => {
      if (sub === dom) {
        return true;
      }
      if (sub.length === 1 && sub[0].semver === ANY) {
        if (dom.length === 1 && dom[0].semver === ANY) {
          return true;
        } else if (options.includePrerelease) {
          sub = minimumVersionWithPreRelease;
        } else {
          sub = minimumVersion;
        }
      }
      if (dom.length === 1 && dom[0].semver === ANY) {
        if (options.includePrerelease) {
          return true;
        } else {
          dom = minimumVersion;
        }
      }
      const eqSet = /* @__PURE__ */ new Set();
      let gt2, lt;
      for (const c of sub) {
        if (c.operator === ">" || c.operator === ">=") {
          gt2 = higherGT(gt2, c, options);
        } else if (c.operator === "<" || c.operator === "<=") {
          lt = lowerLT(lt, c, options);
        } else {
          eqSet.add(c.semver);
        }
      }
      if (eqSet.size > 1) {
        return null;
      }
      let gtltComp;
      if (gt2 && lt) {
        gtltComp = compare3(gt2.semver, lt.semver, options);
        if (gtltComp > 0) {
          return null;
        } else if (gtltComp === 0 && (gt2.operator !== ">=" || lt.operator !== "<=")) {
          return null;
        }
      }
      for (const eq of eqSet) {
        if (gt2 && !satisfies(eq, String(gt2), options)) {
          return null;
        }
        if (lt && !satisfies(eq, String(lt), options)) {
          return null;
        }
        for (const c of dom) {
          if (!satisfies(eq, String(c), options)) {
            return false;
          }
        }
        return true;
      }
      let higher, lower;
      let hasDomLT, hasDomGT;
      let needDomLTPre = lt && !options.includePrerelease && lt.semver.prerelease.length ? lt.semver : false;
      let needDomGTPre = gt2 && !options.includePrerelease && gt2.semver.prerelease.length ? gt2.semver : false;
      if (needDomLTPre && needDomLTPre.prerelease.length === 1 && lt.operator === "<" && needDomLTPre.prerelease[0] === 0) {
        needDomLTPre = false;
      }
      for (const c of dom) {
        hasDomGT = hasDomGT || c.operator === ">" || c.operator === ">=";
        hasDomLT = hasDomLT || c.operator === "<" || c.operator === "<=";
        if (gt2) {
          if (needDomGTPre) {
            if (c.semver.prerelease && c.semver.prerelease.length && c.semver.major === needDomGTPre.major && c.semver.minor === needDomGTPre.minor && c.semver.patch === needDomGTPre.patch) {
              needDomGTPre = false;
            }
          }
          if (c.operator === ">" || c.operator === ">=") {
            higher = higherGT(gt2, c, options);
            if (higher === c && higher !== gt2) {
              return false;
            }
          } else if (gt2.operator === ">=" && !c.test(gt2.semver)) {
            return false;
          }
        }
        if (lt) {
          if (needDomLTPre) {
            if (c.semver.prerelease && c.semver.prerelease.length && c.semver.major === needDomLTPre.major && c.semver.minor === needDomLTPre.minor && c.semver.patch === needDomLTPre.patch) {
              needDomLTPre = false;
            }
          }
          if (c.operator === "<" || c.operator === "<=") {
            lower = lowerLT(lt, c, options);
            if (lower === c && lower !== lt) {
              return false;
            }
          } else if (lt.operator === "<=" && !c.test(lt.semver)) {
            return false;
          }
        }
        if (!c.operator && (lt || gt2) && gtltComp !== 0) {
          return false;
        }
      }
      if (gt2 && hasDomLT && !lt && gtltComp !== 0) {
        return false;
      }
      if (lt && hasDomGT && !gt2 && gtltComp !== 0) {
        return false;
      }
      if (needDomGTPre || needDomLTPre) {
        return false;
      }
      return true;
    };
    var higherGT = (a, b, options) => {
      if (!a) {
        return b;
      }
      const comp = compare3(a.semver, b.semver, options);
      return comp > 0 ? a : comp < 0 ? b : b.operator === ">" && a.operator === ">=" ? b : a;
    };
    var lowerLT = (a, b, options) => {
      if (!a) {
        return b;
      }
      const comp = compare3(a.semver, b.semver, options);
      return comp < 0 ? a : comp > 0 ? b : b.operator === "<" && a.operator === "<=" ? b : a;
    };
    module2.exports = subset;
  }
});

// ../hub/node_modules/semver/index.js
var require_semver2 = __commonJS({
  "../hub/node_modules/semver/index.js"(exports2, module2) {
    "use strict";
    var internalRe = require_re();
    var constants2 = require_constants();
    var SemVer = require_semver();
    var identifiers = require_identifiers();
    var parse = require_parse();
    var valid4 = require_valid();
    var clean = require_clean();
    var inc = require_inc();
    var diff = require_diff();
    var major = require_major();
    var minor = require_minor();
    var patch = require_patch();
    var prerelease = require_prerelease();
    var compare3 = require_compare();
    var rcompare = require_rcompare();
    var compareLoose = require_compare_loose();
    var compareBuild = require_compare_build();
    var sort = require_sort();
    var rsort = require_rsort();
    var gt2 = require_gt();
    var lt = require_lt();
    var eq = require_eq();
    var neq = require_neq();
    var gte = require_gte();
    var lte = require_lte();
    var cmp = require_cmp();
    var coerce = require_coerce();
    var truncate = require_truncate();
    var Comparator = require_comparator();
    var Range = require_range();
    var satisfies = require_satisfies();
    var toComparators = require_to_comparators();
    var maxSatisfying = require_max_satisfying();
    var minSatisfying = require_min_satisfying();
    var minVersion = require_min_version();
    var validRange = require_valid2();
    var outside = require_outside();
    var gtr = require_gtr();
    var ltr = require_ltr();
    var intersects = require_intersects();
    var simplifyRange = require_simplify();
    var subset = require_subset();
    module2.exports = {
      parse,
      valid: valid4,
      clean,
      inc,
      diff,
      major,
      minor,
      patch,
      prerelease,
      compare: compare3,
      rcompare,
      compareLoose,
      compareBuild,
      sort,
      rsort,
      gt: gt2,
      lt,
      eq,
      neq,
      gte,
      lte,
      cmp,
      coerce,
      truncate,
      Comparator,
      Range,
      satisfies,
      toComparators,
      maxSatisfying,
      minSatisfying,
      minVersion,
      validRange,
      outside,
      gtr,
      ltr,
      intersects,
      simplifyRange,
      subset,
      SemVer,
      re: internalRe.re,
      src: internalRe.src,
      tokens: internalRe.t,
      SEMVER_SPEC_VERSION: constants2.SEMVER_SPEC_VERSION,
      RELEASE_TYPES: constants2.RELEASE_TYPES,
      compareIdentifiers: identifiers.compareIdentifiers,
      rcompareIdentifiers: identifiers.rcompareIdentifiers
    };
  }
});

// cooperative-guest-entry.ts
var cooperative_guest_entry_exports = {};
__export(cooperative_guest_entry_exports, {
  runCooperativeGuestEntry: () => runCooperativeGuestEntry,
  runCooperativeGuestReceipt: () => runCooperativeGuestReceipt
});
module.exports = __toCommonJS(cooperative_guest_entry_exports);

// ../hub/electron/linux-permanent-setup.ts
var import_node_path10 = __toESM(require("node:path"));

// ../hub/shared/installation.ts
var import_semver = __toESM(require_semver2());
var { gt, valid } = import_semver.default;
var INSTALLATION_PRODUCT = "dev.diagnostichub.desktop";
var INSTALLATION_RECORD = ".diagnostic-hub-installation.json";
var INSTALLATION_MANIFEST = ".diagnostic-hub-release.json";
var MAX_INSTALLATION_RECORD_BYTES = 16 * 1024;
var MAX_INSTALLATION_MANIFEST_BYTES = 4 * 1024 * 1024;
var MAX_INSTALLATION_FILES = 2e4;
var MAX_INSTALLATION_PAYLOAD_BYTES = 2 * 1024 * 1024 * 1024;
var layouts = {
  "windows-nsis": { platform: "win32", arch: ["x64"], entry: "Diagnostic Hub.exe", payload: "" },
  "windows-folder": {
    platform: "win32",
    arch: ["x64"],
    entry: "app/Diagnostic Hub.exe",
    payload: "app/"
  },
  "macos-bundle": {
    platform: "darwin",
    arch: ["x64", "arm64"],
    entry: "Diagnostic Hub.app/Contents/MacOS/Diagnostic Hub",
    payload: "Diagnostic Hub.app/"
  },
  "linux-folder": {
    platform: "linux",
    arch: ["x64"],
    entry: "app/diagnostic-hub",
    payload: "app/"
  },
  "linux-appimage": {
    platform: "linux",
    arch: ["x64"],
    entry: "Diagnostic-Hub-linux-x64.AppImage",
    payload: ""
  }
};
function record(input, fields7) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Invalid installation metadata.");
  const value = input;
  if (Object.keys(value).some((key) => !fields7.includes(key)))
    throw Error("Unsupported installation metadata fields.");
  return value;
}
function hash(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function version(value) {
  return typeof value === "string" && value.length <= 128 && valid(value) === value;
}
function supportedInstallHost(platform, arch) {
  return (platform === "win32" || platform === "linux") && arch === "x64" || platform === "darwin" && (arch === "x64" || arch === "arm64");
}
function relativeFile(value, windows) {
  if (typeof value !== "string" || !value || value.length > 1024 || /[\\\x00-\x1f\x7f]/.test(value) || value.startsWith("/") || /^[a-z]:/i.test(value) || value.split("/").some((part) => !part || part === "." || part === ".."))
    throw Error("Unsafe installation file path.");
  if (windows && value.split("/").some(
    (part) => /[<>:"|?*]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i.test(part)
  ))
    throw Error("Unsafe Windows installation filename.");
  return value;
}
function validateInstallationRecord(input) {
  const value = record(input, [
    "schemaVersion",
    "product",
    "installationId",
    "manifestSHA256",
    "profile"
  ]);
  if (value.schemaVersion !== 1 || value.product !== INSTALLATION_PRODUCT || typeof value.installationId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value.installationId
  ) || !hash(value.manifestSHA256) || !["dedicated", "existing-mac"].includes(value.profile))
    throw Error("Invalid installation identity.");
  return {
    schemaVersion: 1,
    product: INSTALLATION_PRODUCT,
    installationId: value.installationId,
    manifestSHA256: value.manifestSHA256,
    profile: value.profile
  };
}
function validateInstallationManifest(input) {
  const value = record(input, [
    "schemaVersion",
    "product",
    "layout",
    "platform",
    "arch",
    "version",
    "sourceCommit",
    "entryPoint",
    "files"
  ]);
  if (value.schemaVersion !== 1 || value.product !== INSTALLATION_PRODUCT || typeof value.layout !== "string" || !Object.hasOwn(layouts, value.layout) || !version(value.version) || typeof value.sourceCommit !== "string" || !/^[a-f0-9]{40}$/.test(value.sourceCommit) || !Array.isArray(value.files) || !value.files.length || value.files.length > MAX_INSTALLATION_FILES)
    throw Error("Invalid installation release manifest.");
  const layout = value.layout;
  const expected = layouts[layout];
  if (value.platform !== expected.platform || !supportedInstallHost(value.platform, value.arch) || !expected.arch.includes(value.arch) || value.entryPoint !== expected.entry)
    throw Error("Installation platform, architecture or entry point does not match.");
  const seen = /* @__PURE__ */ new Set();
  let bytes = 0;
  const files = value.files.map((input2) => {
    const item = record(input2, ["kind", "path", "bytes", "sha256", "target"]);
    const filename = relativeFile(item.path, value.platform === "win32");
    if (!filename.startsWith(expected.payload) || filename === INSTALLATION_RECORD || filename === INSTALLATION_MANIFEST)
      throw Error("Installation file is outside the declared payload.");
    const key = filename.normalize("NFC");
    const collisionKey = value.platform === "linux" ? key : key.toLowerCase();
    if (seen.has(collisionKey)) throw Error("Duplicate installation file path.");
    seen.add(collisionKey);
    if (item.kind === "file") {
      if (item.target !== void 0 || !Number.isSafeInteger(item.bytes) || item.bytes < 0 || item.bytes > MAX_INSTALLATION_PAYLOAD_BYTES || !hash(item.sha256))
        throw Error("Invalid installation file integrity record.");
      bytes += item.bytes;
      if (bytes > MAX_INSTALLATION_PAYLOAD_BYTES)
        throw Error("Installation payload exceeds its bound.");
      return {
        kind: "file",
        path: filename,
        bytes: item.bytes,
        sha256: item.sha256
      };
    }
    if (item.kind !== "link" || value.platform === "win32" || layout === "linux-appimage" || item.bytes !== void 0 || item.sha256 !== void 0 || typeof item.target !== "string" || !item.target || item.target.length > 1024 || /[\\\x00-\x1f\x7f]/.test(item.target) || item.target.startsWith("/") || /^[a-z]:/i.test(item.target))
      throw Error("Unsupported installation link.");
    const components = filename.split("/").slice(0, -1);
    for (const component of item.target.split("/")) {
      if (!component || component === ".") continue;
      if (component === "..") {
        if (!components.length) throw Error("Installation link escapes its payload.");
        components.pop();
      } else {
        components.push(component);
      }
    }
    const target = components.join("/");
    if (target === ".." || target.startsWith("../") || !target.startsWith(expected.payload) || target === expected.payload.slice(0, -1))
      throw Error("Installation link escapes its payload.");
    return { kind: "link", path: filename, target: item.target };
  });
  if (!files.some((file) => file.kind === "file" && file.path === expected.entry))
    throw Error("Installation entry point is absent.");
  return {
    schemaVersion: 1,
    product: INSTALLATION_PRODUCT,
    layout,
    platform: value.platform,
    arch: value.arch,
    version: value.version,
    sourceCommit: value.sourceCommit,
    entryPoint: expected.entry,
    files
  };
}
function installationActions(installedVersion, candidateVersion) {
  if (installedVersion !== null && !version(installedVersion) || candidateVersion !== null && !version(candidateVersion))
    throw Error("Invalid installation maintenance version.");
  if (!installedVersion) return candidateVersion ? ["install"] : [];
  if (!candidateVersion || gt(installedVersion, candidateVersion)) return ["launch"];
  return gt(candidateVersion, installedVersion) ? ["launch", "update"] : ["launch", "repair"];
}

// ../hub/electron/physical-fs.ts
var nodeFS = __toESM(require("node:fs"));
var import_node_module = require("node:module");
function diskFileSystem() {
  if (!process.versions.electron) return nodeFS;
  const loadBuiltin = (0, import_node_module.createRequire)(process.execPath);
  return loadBuiltin("original-fs");
}
var physicalFS = diskFileSystem();

// ../hub/electron/setup-paths.ts
var { lstat, realpath, unlink, rmdir, rename, mkdir, writeFile, copyFile } = physicalFS.promises;
var { constants } = physicalFS;

// ../hub/electron/installation-maintenance.ts
var { lstatSync } = physicalFS;
var { open } = physicalFS.promises;
var SETUP_PAYLOAD = "diagnostic-hub-setup-payload.json";
var SETUP_OWNER = ".diagnostic-hub-ownership.json";

// ../hub/electron/linux-setup-review.ts
var import_node_crypto2 = require("node:crypto");

// ../hub/electron/linux-menu-ownership.ts
var import_node_path2 = __toESM(require("node:path"));

// ../hub/electron/linux-setup-ui.ts
var import_node_path = __toESM(require("node:path"));
var import_node_crypto = require("node:crypto");
var import_semver2 = __toESM(require_semver2());

// ../hub/electron/linux-window-identity.ts
function installedLinuxDesktopName(installationId) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    installationId
  ))
    throw Error("Invalid Linux installation identity.");
  return "diagnostic-hub-" + installationId + ".desktop";
}

// ../hub/electron/linux-setup-ui.ts
var { valid: valid2 } = import_semver2.default;
var clone = (value) => JSON.parse(JSON.stringify(value));
var digest = (value) => (0, import_node_crypto.createHash)("sha256").update(value).digest("hex");
var uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
var absolute = (value) => typeof value === "string" && value.length <= 240 && value.startsWith("/") && import_node_path.default.posix.normalize(value) === value && !/[\\\x00-\x1f\x7f]/.test(value);
var inside = (root2, value) => value === root2 || value.startsWith(root2 + "/");
function linuxReviewArguments(args) {
  const result = {
    root: "",
    menu: false,
    menuExplicit: false,
    terminal: false,
    version: "",
    operation: "review"
  };
  const seen = /* @__PURE__ */ new Set();
  for (let at = 0; at < args.length; at++) {
    const name2 = args[at], key = name2 === "--no-menu" ? "--menu" : name2;
    if (seen.has(key)) throw Error("LINUX_REVIEW_ARGUMENT");
    seen.add(key);
    if (["--install-directory", "--version", "--operation"].includes(name2)) {
      const value = args[++at];
      if (!value || value.startsWith("--")) throw Error("LINUX_REVIEW_ARGUMENT");
      if (name2 === "--install-directory") result.root = value;
      else if (name2 === "--version") result.version = value.replace(/^v/, "");
      else result.operation = value;
    } else if (name2 === "--menu" || name2 === "--no-menu") {
      result.menu = name2 === "--menu";
      result.menuExplicit = true;
    } else if (name2 === "--terminal") result.terminal = true;
    else if (name2 !== "--no-launch") throw Error("LINUX_REVIEW_ARGUMENT");
  }
  if (!absolute(result.root) || !result.version || valid2(result.version) !== result.version || !["review", "install", "repair", "update", "launch", "rollback"].includes(result.operation))
    throw Error("LINUX_REVIEW_ARGUMENT");
  return result;
}
var desktopToken = (value) => ('"' + value.replace(/[\\"`$]/g, (char) => "\\" + char) + '"').replaceAll("\\", "\\\\");
function linuxMenuPlan(host, root2, installationId, dataHome) {
  host = clone(host);
  if (host.platform !== "linux" || host.arch !== "x64" || !Number.isSafeInteger(host.uid) || host.uid <= 0 || host.euid !== host.uid || !uuid.test(installationId) || ![host.home, root2, dataHome].every(absolute) || root2 === host.home || dataHome === host.home || !inside(host.home, root2) || !inside(host.home, dataHome) || inside(root2, dataHome) || inside(dataHome, root2))
    throw Error("LINUX_MENU_LOCATION");
  const desktopName = installedLinuxDesktopName(installationId);
  const shell = 'r="$(/usr/bin/base64 --decode <<< "$1")" || exit 1; exec "$r/app/AppRun"';
  const encodedRoot = Buffer.from(root2).toString("base64");
  const bytes = "[Desktop Entry]\nVersion=1.0\nType=Application\nName=Diagnostic Hub (" + installationId.slice(0, 8) + ")\nExec=/bin/bash -c " + desktopToken(shell) + " -- " + encodedRoot + "\nTerminal=false\nStartupWMClass=" + desktopName.replace(/\.desktop$/, "") + "\nCategories=Development;\nX-DiagnosticHub-InstallationId=" + installationId + "\n";
  if (Buffer.byteLength(bytes) > 8192) throw Error("LINUX_MENU_BOUND");
  return {
    path: import_node_path.default.posix.join(dataHome, "applications", desktopName),
    bytes,
    sha256: digest(bytes),
    installationId,
    root: root2,
    uid: host.uid,
    desktopName,
    requiredTools: ["/bin/bash", "/usr/bin/base64"],
    publicationAvailable: false
  };
}

// ../hub/electron/linux-menu-ownership.ts
var copy = (x) => JSON.parse(JSON.stringify(x));
var sameLinuxMenu = (a, b) => {
  const ordered2 = (v) => Array.isArray(v) ? v.map(ordered2) : v && typeof v === "object" ? Object.fromEntries(
    Object.entries(v).sort(([a2], [b2]) => a2.localeCompare(b2)).map(([k, x]) => [k, ordered2(x)])
  ) : v;
  return JSON.stringify(ordered2(a)) === JSON.stringify(ordered2(b));
};
function fields(v, names) {
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.keys(v).length !== names.length || Object.keys(v).some((k) => !names.includes(k)))
    throw Error("LINUX_MENU_GRAMMAR");
}
var inside2 = (a, b) => b === a || b.startsWith(a + "/");
function checkedLinuxMenuChoice(context) {
  const choice = copy(context.menu);
  fields(choice, ["dataHome", "selected"]);
  if (typeof choice.dataHome !== "string" || typeof choice.selected !== "boolean")
    throw Error("LINUX_MENU_CHOICE");
  linuxMenuPlan(context.host, context.root, context.installationId, choice.dataHome);
  for (const protectedRoot of [context.host.sourceRoot, context.host.appData])
    if (inside2(protectedRoot, choice.dataHome) || inside2(choice.dataHome, protectedRoot))
      throw Error("LINUX_MENU_LOCATION");
  return choice;
}
function desiredLinuxMenu(context) {
  const choice = checkedLinuxMenuChoice(context);
  const plan = linuxMenuPlan(context.host, context.root, context.installationId, choice.dataHome);
  return {
    record: {
      kind: "linux-desktop",
      path: plan.path,
      root: plan.root,
      installationId: plan.installationId,
      uid: plan.uid,
      bytes: Buffer.byteLength(plan.bytes),
      sha256: plan.sha256
    },
    text: plan.bytes
  };
}
function checkedLinuxMenuRecord(input, context) {
  fields(input, ["kind", "path", "root", "installationId", "uid", "bytes", "sha256"]);
  const record2 = copy(input);
  const expected = desiredLinuxMenu(context).record;
  if (record2.kind !== "linux-desktop" || record2.path !== expected.path || record2.root !== context.root || record2.installationId !== context.installationId || record2.uid !== context.host.uid || !Number.isSafeInteger(record2.bytes) || record2.bytes <= 0 || record2.bytes > 8192 || typeof record2.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(record2.sha256))
    throw Error("LINUX_MENU_OWNERSHIP");
  return record2;
}
function checkedLinuxMenuFile(input, uid2) {
  fields(input, ["identity", "bytes", "sha256"]);
  fields(input.identity, ["dev", "ino", "uid"]);
  const file = copy(input);
  if (!Number.isSafeInteger(file.identity.dev) || file.identity.dev < 0 || !Number.isSafeInteger(file.identity.ino) || file.identity.ino <= 0 || file.identity.uid !== uid2 || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 8192 || typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256))
    throw Error("LINUX_MENU_FILE");
  return file;
}
function checkedLinuxMenuView(input, uid2) {
  fields(input, ["current", "candidate", "previous"]);
  const view = copy(input);
  const identities = /* @__PURE__ */ new Set();
  for (const slot of ["current", "candidate", "previous"])
    if (view[slot] !== null) {
      const value = checkedLinuxMenuFile(view[slot], uid2), key = value.identity.dev + ":" + value.identity.ino;
      if (identities.has(key)) throw Error("LINUX_MENU_ALIAS");
      identities.add(key);
    }
  return view;
}
function prepareLinuxMenuJournal(context, beforeInput, fileInput) {
  const choice = checkedLinuxMenuChoice(context);
  const before = beforeInput === null ? null : checkedLinuxMenuRecord(beforeInput, context);
  const beforeFile = fileInput === null ? null : checkedLinuxMenuFile(fileInput, context.host.uid);
  const desired = desiredLinuxMenu(context).record;
  if (before && beforeFile && (before.sha256 !== beforeFile.sha256 || before.bytes !== beforeFile.bytes))
    throw Error("LINUX_MENU_FOREIGN_OR_EDITED");
  if (!before && beforeFile && choice.selected) throw Error("LINUX_MENU_FOREIGN_OR_EDITED");
  const after = choice.selected ? desired : null;
  const action = choice.selected ? !beforeFile ? "create" : sameLinuxMenu(before, after) ? "unchanged" : "replace" : before ? beforeFile ? "deselect" : "drop-absent" : beforeFile ? "retain-foreign" : "retain-absent";
  return { action, before, after, beforeFile, phase: "pending" };
}
function checkedLinuxMenuJournal(input, context) {
  fields(input, ["action", "before", "after", "beforeFile", "phase"]);
  const value = copy(input);
  const expected = prepareLinuxMenuJournal(context, value.before, value.beforeFile);
  if (!sameLinuxMenu({ ...value, phase: "pending" }, expected) || ![
    "pending",
    "staged",
    "retained",
    "applied",
    "rollback-pending",
    "rollback-candidate-retained",
    "restored"
  ].includes(value.phase))
    throw Error("LINUX_MENU_JOURNAL");
  return value;
}
function assertLinuxMenuAdvance(before, after) {
  const next = {
    pending: ["staged", "retained", "applied"],
    staged: ["retained", "applied"],
    retained: ["applied"],
    applied: ["rollback-pending"],
    "rollback-pending": ["rollback-candidate-retained"],
    "rollback-candidate-retained": ["restored"],
    restored: []
  };
  if (!sameLinuxMenu({ ...before, phase: after.phase }, after) || !next[before.phase]?.includes(after.phase))
    throw Error("LINUX_MENU_JOURNAL_TRANSITION");
}
function linuxMenuPaths(context, work) {
  return {
    current: desiredLinuxMenu(context).record.path,
    candidate: import_node_path2.default.posix.join(work, "menu-candidate.desktop"),
    previous: import_node_path2.default.posix.join(work, "menu-previous.desktop")
  };
}
function assertLinuxMenuPhase(viewInput, journalInput, context) {
  const view = checkedLinuxMenuView(viewInput, context.host.uid);
  const journal = checkedLinuxMenuJournal(journalInput, context);
  const written = journal.action === "create" || journal.action === "replace";
  const retained5 = journal.action === "replace" || journal.action === "deselect";
  const content = (value) => value !== null && journal.after !== null && value.bytes === journal.after.bytes && value.sha256 === journal.after.sha256;
  const exact = (a, b) => sameLinuxMenu(a, b);
  let valid4 = false;
  if (journal.phase === "pending")
    valid4 = exact(view.current, journal.beforeFile) && view.candidate === null && view.previous === null;
  if (journal.phase === "staged")
    valid4 = written && exact(view.current, journal.beforeFile) && content(view.candidate) && view.previous === null;
  if (journal.phase === "retained")
    valid4 = retained5 && view.current === null && journal.beforeFile !== null && exact(view.previous, journal.beforeFile) && (written ? content(view.candidate) : view.candidate === null);
  if (journal.phase === "applied" || journal.phase === "rollback-pending")
    valid4 = (written ? content(view.current) : exact(view.current, journal.action === "deselect" ? null : journal.beforeFile)) && view.candidate === null && (retained5 ? journal.beforeFile !== null && exact(view.previous, journal.beforeFile) : view.previous === null);
  if (journal.phase === "rollback-candidate-retained")
    valid4 = (written ? view.current === null && content(view.candidate) : view.candidate === null && exact(view.current, journal.action === "deselect" ? null : journal.beforeFile)) && (retained5 ? journal.beforeFile !== null && exact(view.previous, journal.beforeFile) : view.previous === null);
  if (journal.phase === "restored")
    valid4 = exact(view.current, journal.beforeFile) && view.previous === null && (written ? content(view.candidate) : view.candidate === null);
  if (!valid4) throw Error("LINUX_MENU_PHASE_FILES_DIFFER");
}

// ../hub/electron/linux-setup-review.ts
var sameNode = (a, b) => b !== null && Object.keys(a).every((key) => a[key] === b[key]);
function regular(node, limit2, uid2, privateFile) {
  if (node.kind !== "file" || node.uid !== uid2 || node.nlink !== 1 || !Number.isSafeInteger(node.size) || node.size < 0 || node.size > limit2 || (node.mode & 3602) !== 0 || privateFile && (node.mode & 63) !== 0)
    throw Error("Linux setup requires bounded, owned regular files without aliases.");
}
function fromStat(stat) {
  return {
    kind: stat.isSymbolicLink() ? "other" : stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other",
    uid: stat.uid,
    mode: stat.mode,
    dev: stat.dev,
    ino: stat.ino,
    nlink: stat.nlink,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs
  };
}
function createLinuxReviewDisk(filesystem = physicalFS.promises) {
  return {
    async node(file) {
      try {
        return fromStat(await filesystem.lstat(file));
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    canonical: (directory) => filesystem.realpath(directory),
    async names(directory, limit2) {
      const result = [], handle = await filesystem.opendir(directory);
      try {
        for (; ; ) {
          const entry3 = await handle.read();
          if (!entry3) break;
          if (result.length >= limit2)
            throw Error("Linux directory inventory exceeds its bound.");
          result.push(entry3.name);
        }
      } finally {
        await handle.close();
      }
      return result;
    },
    async bytes(file, limit2, uid2) {
      const before = await this.node(file);
      if (!before) throw Error("Required Linux setup metadata is missing.");
      regular(before, limit2, uid2, true);
      const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = physicalFS.constants;
      const handle = await filesystem.open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      try {
        if (!sameNode(before, fromStat(await handle.stat())))
          throw Error("Linux metadata identity changed.");
        const buffer = Buffer.alloc(limit2 + 1);
        let count2 = 0;
        while (count2 < buffer.length) {
          const read = await handle.read(buffer, count2, buffer.length - count2, count2);
          if (!read.bytesRead) break;
          count2 += read.bytesRead;
        }
        if (count2 !== before.size || count2 > limit2 || !sameNode(before, fromStat(await handle.stat())) || !sameNode(before, await this.node(file)))
          throw Error("Linux metadata changed during its bounded read.");
        return buffer.subarray(0, count2);
      } finally {
        await handle.close();
      }
    },
    async digest(file, bytes, uid2) {
      const before = await this.node(file);
      if (!before) throw Error("Linux payload file is missing.");
      regular(before, bytes, uid2, false);
      if (before.size !== bytes) throw Error("Linux payload length differs.");
      const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = physicalFS.constants;
      const handle = await filesystem.open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      try {
        if (!sameNode(before, fromStat(await handle.stat())))
          throw Error("Linux payload identity changed.");
        const buffer = Buffer.alloc(65536), digest3 = (0, import_node_crypto2.createHash)("sha256");
        let total = 0;
        for (; ; ) {
          const read = await handle.read(
            buffer,
            0,
            Math.min(buffer.length, bytes - total + 1),
            total
          );
          if (!read.bytesRead) break;
          total += read.bytesRead;
          if (total > bytes) throw Error("Linux payload exceeds declared length.");
          digest3.update(buffer.subarray(0, read.bytesRead));
        }
        if (total !== bytes || !sameNode(before, fromStat(await handle.stat())) || !sameNode(before, await this.node(file)))
          throw Error("Linux payload changed during verification.");
        return digest3.digest("hex");
      } finally {
        await handle.close();
      }
    }
  };
}
var linuxReviewDisk = createLinuxReviewDisk();

// ../hub/electron/linux-native-host.ts
var import_node_path7 = __toESM(require("node:path"));
var import_node_crypto7 = require("node:crypto");
var import_node_net2 = require("node:net");
var import_node_os = require("node:os");
var import_node_util3 = require("node:util");

// ../hub/electron/linux-rename-noreplace.ts
var import_node_util = require("node:util");
var LINUX_RENAME_ABI = Object.freeze({
  abiVersion: 1,
  napiVersion: 8,
  statusVersion: 1,
  platform: "linux",
  arch: "x64"
});
var codes = [
  "",
  "ERR_DH_RENAME_EXISTS",
  "ERR_DH_RENAME_UNSUPPORTED",
  "ERR_DH_RENAME_PERMISSION",
  "ERR_DH_RENAME_CROSS_DEVICE",
  "ERR_DH_RENAME_ARGUMENT",
  "ERR_DH_RENAME_BAD_FD",
  "ERR_DH_RENAME_UNKNOWN",
  "ERR_DH_RENAME_INTERRUPTED",
  "ERR_DH_RENAME_READ_ONLY",
  "ERR_DH_RENAME_BUSY"
];
function refusal(code) {
  const error = Error(code);
  Object.defineProperty(error, "code", { value: code, enumerable: true });
  throw error;
}
function name(value) {
  if (typeof value !== "string" || !value || value.length > 255 || value === "." || value === ".." || /[\\/\x00-\x1f\x7f]/.test(value) || Buffer.byteLength(value, "utf8") > 255)
    return false;
  for (let at = 0; at < value.length; at++) {
    const code = value.charCodeAt(at);
    if (code >= 55296 && code <= 56319) {
      const next = value.charCodeAt(++at);
      if (!(next >= 56320 && next <= 57343)) return false;
    } else if (code >= 56320 && code <= 57343) return false;
  }
  return true;
}
function captureModule(module2, host) {
  try {
    if (!host || typeof host !== "object" || import_node_util.types.isProxy(host))
      return refusal("ERR_DH_RENAME_HOST");
    const fields8 = Object.getOwnPropertyDescriptors(host);
    if (Reflect.ownKeys(host).length !== 3 || !["platform", "arch", "napiVersion"].every(
      (key) => fields8[key] && Object.hasOwn(fields8[key], "value")
    ) || fields8.platform.value !== "linux" || fields8.arch.value !== "x64" || typeof fields8.napiVersion.value !== "number" || !Number.isInteger(fields8.napiVersion.value) || fields8.napiVersion.value < 8)
      return refusal("ERR_DH_RENAME_HOST");
  } catch {
    return refusal("ERR_DH_RENAME_HOST");
  }
  if (!module2 || typeof module2 !== "object" || import_node_util.types.isProxy(module2) || Array.isArray(module2))
    return refusal("ERR_DH_RENAME_ABI");
  let descriptors;
  try {
    descriptors = Object.getOwnPropertyDescriptors(module2);
  } catch {
    return refusal("ERR_DH_RENAME_ABI");
  }
  const version3 = descriptors.abiVersion?.value;
  if (version3 !== 1 && version3 !== 2) return refusal("ERR_DH_RENAME_ABI");
  const fields7 = [
    "abiVersion",
    "napiVersion",
    "statusVersion",
    "platform",
    "arch",
    "renameNoReplace",
    ...version3 === 2 ? ["unlinkOwned"] : []
  ];
  try {
    if (Reflect.ownKeys(module2).length !== fields7.length || Reflect.ownKeys(module2).some((key) => typeof key !== "string" || !fields7.includes(key)))
      return refusal("ERR_DH_RENAME_ABI");
    for (const field2 of fields7)
      if (!descriptors[field2] || !Object.hasOwn(descriptors[field2], "value") || descriptors[field2].get || descriptors[field2].set)
        return refusal("ERR_DH_RENAME_ABI");
  } catch {
    return refusal("ERR_DH_RENAME_ABI");
  }
  for (const [field2, expected] of Object.entries(LINUX_RENAME_ABI))
    if (descriptors[field2].value !== (field2 === "abiVersion" ? version3 : expected))
      return refusal("ERR_DH_RENAME_ABI");
  if (version3 === 2 && typeof descriptors.unlinkOwned.value !== "function")
    return refusal("ERR_DH_RENAME_ABI");
  const invoke = descriptors.renameNoReplace.value;
  if (typeof invoke !== "function") return refusal("ERR_DH_RENAME_ABI");
  return {
    version: version3,
    invoke,
    unlink: version3 === 2 ? descriptors.unlinkOwned.value : null
  };
}
function checkedLinuxRenameBinding(module2, host) {
  const { invoke } = captureModule(module2, host);
  return (sourceFD, sourceName, destinationFD, destinationName) => {
    if (![sourceFD, destinationFD].every(
      (fd) => Number.isInteger(fd) && fd >= 0 && fd <= 2147483647
    ) || !name(sourceName) || !name(destinationName) || sourceFD === destinationFD && sourceName === destinationName)
      return refusal("ERR_DH_RENAME_ARGUMENT");
    let status;
    try {
      status = Reflect.apply(invoke, void 0, [
        sourceFD,
        sourceName,
        destinationFD,
        destinationName
      ]);
    } catch {
      return refusal("ERR_DH_RENAME_NATIVE_EXCEPTION");
    }
    if (status === 0) return;
    if (typeof status !== "number" || !Number.isInteger(status) || status < 1 || status >= codes.length)
      return refusal("ERR_DH_RENAME_ACK");
    return refusal(codes[status]);
  };
}
function checkedLinuxUnlinkBinding(module2, host) {
  const captured = captureModule(module2, host);
  if (captured.version === 1) return null;
  const invoke = captured.unlink;
  return (parentFD, selected, kind, expected) => {
    if (!expected || typeof expected !== "object" || import_node_util.types.isProxy(expected))
      return refusal("ERR_DH_UNLINK_ARGUMENT");
    const fields7 = Object.getOwnPropertyDescriptors(expected);
    if (Reflect.ownKeys(expected).length !== 2 || !fields7.dev || !fields7.ino || !Object.hasOwn(fields7.dev, "value") || !Object.hasOwn(fields7.ino, "value"))
      return refusal("ERR_DH_UNLINK_ARGUMENT");
    const dev = fields7.dev.value, ino = fields7.ino.value;
    if (!Number.isInteger(parentFD) || parentFD < 0 || parentFD > 2147483647 || !name(selected) || kind !== "file" && kind !== "directory" || typeof dev !== "number" || !Number.isSafeInteger(dev) || dev < 0 || typeof ino !== "number" || !Number.isSafeInteger(ino) || ino <= 0)
      return refusal("ERR_DH_UNLINK_ARGUMENT");
    const status = Reflect.apply(invoke, void 0, [
      parentFD,
      selected,
      kind === "directory" ? 1 : 0,
      dev,
      ino
    ]);
    if (status === 0) return;
    if (typeof status !== "number" || !Number.isInteger(status) || status < 1 || status >= codes.length)
      return refusal("ERR_DH_UNLINK_ACK");
    return refusal(codes[status].replace("ERR_DH_RENAME_", "ERR_DH_UNLINK_"));
  };
}

// ../hub/electron/linux-native-backend.ts
var import_node_path6 = __toESM(require("node:path"));
var import_node_crypto6 = require("node:crypto");
var import_node_net = require("node:net");

// ../hub/electron/linux-transaction-model.ts
var import_node_path3 = __toESM(require("node:path"));
var import_node_crypto3 = require("node:crypto");
var MAX_LINUX_RETAINED_GENERATIONS = 8;
var digest2 = (text) => (0, import_node_crypto3.createHash)("sha256").update(text).digest("hex");
var hash2 = /^[a-f0-9]{64}$/;
var uuid2 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
var canonical = (value) => typeof value === "string" && value.length > 1 && value.length <= 240 && value.startsWith("/") && import_node_path3.default.posix.normalize(value) === value && !/[\\\x00-\x1f\x7f]/.test(value);
var inside3 = (parent, child) => child === parent || child.startsWith(parent + "/");
var positive = (value) => Number.isSafeInteger(value) && value > 0;
function fields2(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== allowed.length || Object.keys(value).some((key) => !allowed.includes(key)))
    throw Error("closed model grammar");
}
function copy2(value) {
  const bytes = JSON.stringify(value);
  if (!bytes || Buffer.byteLength(bytes) > MAX_INSTALLATION_MANIFEST_BYTES * (7 + MAX_LINUX_RETAINED_GENERATIONS) + 262144)
    throw Error("model input bound");
  return JSON.parse(bytes);
}
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, ordered(item)])
    );
  return value;
}
var equal = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
var linuxModelReviewSHA256 = (view) => digest2(JSON.stringify(ordered(copy2(view))));
function owner(value) {
  fields2(value, ["pid", "startTicks", "executable"]);
  if (!positive(value.pid) || typeof value.startTicks !== "string" || !/^[1-9][0-9]{0,19}$/.test(value.startTicks) || !canonical(value.executable))
    throw Error("model owner");
}
function identity(value, uid2) {
  fields2(value, ["dev", "ino", "uid"]);
  if (!Number.isSafeInteger(value.dev) || value.dev < 0 || !positive(value.ino) || value.uid !== uid2)
    throw Error("model inode owner");
}
function manifest(value) {
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_INSTALLATION_MANIFEST_BYTES)
    throw Error("manifest bound");
  const parsed = validateInstallationManifest(value);
  if (parsed.layout !== "linux-folder" || parsed.platform !== "linux" || parsed.arch !== "x64" || parsed.files.some((file) => file.kind !== "file"))
    throw Error("model Linux layout");
  return parsed;
}
function manifestDigest(value) {
  return digest2(JSON.stringify(manifest(value)));
}
function source(value, uid2, payload = false) {
  fields2(
    value,
    payload ? [
      "identity",
      "manifest",
      "verifiedManifestSHA256",
      "installationId",
      "transactionId",
      "root",
      "profile",
      ...Object.hasOwn(value, "menu") ? ["menu"] : []
    ] : ["identity", "manifest", "verifiedManifestSHA256"]
  );
  identity(value.identity, uid2);
  if (manifestDigest(value.manifest) !== value.verifiedManifestSHA256)
    throw Error("model unverified bytes");
}
function profile(plan) {
  return import_node_path3.default.posix.join(plan.host.appData, "DiagnosticHub", "profiles", plan.installationId);
}
function validateView(view, plan, historicalConfirmed = false) {
  fields2(view, [
    "activity",
    "parents",
    "source",
    "root",
    "stage",
    "previous",
    "journal",
    ...Object.hasOwn(view, "history") ? ["history"] : [],
    ...Object.hasOwn(plan, "menu") ? ["menu"] : []
  ]);
  if (Object.hasOwn(plan, "menu")) checkedLinuxMenuView(view.menu, plan.host.uid);
  fields2(view.activity, ["root", "stage", "previous"]);
  if (Object.values(view.activity).some((state) => state !== "inactive"))
    throw Error("busy or uninspectable model slot");
  source(view.source, plan.host.uid);
  if (view.source.manifest.version !== plan.host.version) throw Error("source version");
  const expectedParents = /* @__PURE__ */ new Set(["/"]);
  for (const target of [
    import_node_path3.default.posix.dirname(plan.root),
    plan.host.sourceRoot,
    plan.host.appData,
    ...plan.menu ? [import_node_path3.default.posix.join(plan.menu.dataHome, "applications")] : []
  ]) {
    let cursor = target;
    for (; ; ) {
      expectedParents.add(cursor);
      if (cursor === "/") break;
      cursor = import_node_path3.default.posix.dirname(cursor);
    }
  }
  if (!Array.isArray(view.parents) || view.parents.length !== expectedParents.size)
    throw Error("complete parent identities required");
  const seen = /* @__PURE__ */ new Set();
  for (const parent of view.parents) {
    fields2(parent, ["path", "dev", "ino", "uid", "mode"]);
    if (!expectedParents.has(parent.path) || seen.has(parent.path) || !positive(parent.ino) || !Number.isSafeInteger(parent.dev) || parent.dev < 0 || !Number.isSafeInteger(parent.mode) || (parent.mode & 61440) !== 16384 || (parent.mode & 3602) !== 0 || (inside3(plan.host.home, parent.path) ? parent.uid !== plan.host.uid : parent.uid !== 0 && parent.uid !== plan.host.uid))
      throw Error("unsafe model parent");
    seen.add(parent.path);
  }
  const sourceParent = view.parents.find((parent) => parent.path === plan.host.sourceRoot);
  if (!equal(view.source.identity, {
    dev: sourceParent.dev,
    ino: sourceParent.ino,
    uid: sourceParent.uid
  }))
    throw Error("source parent binding differs");
  const inodeKeys = view.parents.map((item) => item.dev + ":" + item.ino);
  if (new Set(inodeKeys).size !== inodeKeys.length) throw Error("aliased model parents");
  for (const slot of [view.root, view.stage, view.previous])
    if (slot !== null) {
      source(slot, plan.host.uid, true);
      if (Object.hasOwn(slot, "menu")) {
        if (!plan.menu) throw Error("menu ownership requires menu review");
        checkedLinuxMenuRecord(slot.menu, plan);
      }
      if (slot.root !== plan.root || slot.installationId !== plan.installationId || !uuid2.test(slot.transactionId) || slot.profile !== profile(plan))
        throw Error("foreign model payload");
      const key = slot.identity.dev + ":" + slot.identity.ino;
      if (inodeKeys.includes(key)) throw Error("aliased model slots");
      inodeKeys.push(key);
    }
  if (plan.menu) {
    for (const file of Object.values(view.menu))
      if (file !== null) {
        const key = file.identity.dev + ":" + file.identity.ino;
        if (inodeKeys.includes(key)) throw Error("aliased model menu file");
        inodeKeys.push(key);
      }
  }
  if (Object.hasOwn(view, "history")) {
    if (!view.history) throw Error("model history required");
    fields2(view.history, [
      "journalOriginal",
      "completed",
      ...Object.hasOwn(view.history, "lineage") ? ["lineage"] : [],
      ...Object.hasOwn(view.history, "cleanup") ? ["cleanup"] : []
    ]);
    const original = (value, journal, completed = false) => {
      fields2(value, ["base64", "sha256", ...completed ? ["journal"] : []]);
      if (typeof value.base64 !== "string" || value.base64.length > 10924 || !hash2.test(value.sha256))
        throw Error("journal original bound");
      const bytes = Buffer.from(value.base64, "base64");
      if (!bytes.length || bytes.length > 8192 || bytes.toString("base64") !== value.base64 || (0, import_node_crypto3.createHash)("sha256").update(bytes).digest("hex") !== value.sha256 || !equal(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), journal))
        throw Error("journal original differs");
    };
    if (view.journal === null ? view.history.journalOriginal !== null : view.history.journalOriginal === null)
      throw Error("journal original missing");
    if (view.history.journalOriginal) original(view.history.journalOriginal, view.journal);
    if (view.history.completed) {
      const prior = view.history.completed;
      original(prior, prior.journal, true);
      const { history: _history, ...withoutHistory } = copy2(view);
      validateView(
        { ...withoutHistory, journal: prior.journal },
        {
          ...completedJournalContext(plan, prior.journal),
          transactionId: prior.journal.transactionId
        },
        true
      );
      if (prior.journal.phase !== "candidate-confirmed" && (prior.journal.phase !== "candidate-active" || prior.journal.previousSHA256 !== null))
        throw Error("completed journal phase differs");
    }
    if (Object.hasOwn(view.history, "cleanup")) {
      const cleanup = view.history.cleanup;
      fields2(cleanup, [
        "configuration",
        "initial",
        "snapshotSHA256",
        "entries",
        "progress",
        ...Object.hasOwn(cleanup, "seal") ? ["seal"] : []
      ]);
      fields2(cleanup.progress, ["phase", "index", "leaf"]);
      if (Object.hasOwn(cleanup, "seal")) {
        const seal = cleanup.seal;
        fields2(seal, ["intentSHA256", "state"]);
        if (cleanup.progress.phase !== "complete" || !hash2.test(seal.intentSHA256) || !["preparing", "ready", "gap", "published"].includes(seal.state))
          throw Error("unsupported confirmed seal");
      }
      validateConfiguration(cleanup.configuration);
      if (cleanup.initial.history?.cleanup?.initial.history?.cleanup || cleanup.configuration.action !== "finalize" || cleanup.configuration.root !== plan.root || cleanup.configuration.host.uid !== plan.host.uid || cleanup.configuration.host.home !== plan.host.home || cleanup.configuration.host.appData !== plan.host.appData || cleanup.configuration.installationId !== plan.installationId || !hash2.test(cleanup.snapshotSHA256) || !Number.isInteger(cleanup.entries) || cleanup.entries < 1 || cleanup.entries > 20010 || !Number.isInteger(cleanup.progress.index) || cleanup.progress.index < 0 || cleanup.progress.index > cleanup.entries || ![
        "prepared",
        "previous-issued",
        "previous-retained",
        "deleting",
        "complete"
      ].includes(cleanup.progress.phase) || !["source", "move-issued", "staged", "unlink-issued"].includes(
        cleanup.progress.leaf
      ) || cleanup.progress.phase !== "deleting" && (cleanup.progress.phase === "complete" ? cleanup.progress.index !== cleanup.entries || cleanup.progress.leaf !== "source" : cleanup.progress.index !== 0 || cleanup.progress.leaf !== "source"))
        throw Error("unsupported predecessor cleanup");
      validateView(cleanup.initial, cleanup.configuration);
      assertLinuxRetainedFinalizePreimages(cleanup.initial, cleanup.configuration);
      const original2 = cleanup.initial.journal, confirmed = { ...copy2(original2), phase: "candidate-confirmed" };
      if (cleanup.progress.phase !== "complete") {
        if (!equal(view.root, cleanup.initial.root) || view.stage || view.previous !== null && !equal(view.previous, cleanup.initial.previous) || !equal(view.journal, original2) || !equal(view.history.completed, cleanup.initial.history.completed) || view.history.lineage?.length || !equal(view.source.manifest, cleanup.initial.source.manifest))
          throw Error("pending predecessor cleanup differs");
      } else {
        const anchor = view.journal?.transactionId === original2.transactionId ? view.journal : view.history.completed?.journal;
        const gap = cleanup.seal?.state === "gap" && !view.journal && !view.history.completed && !view.previous && !view.stage && equal(view.root, cleanup.initial.root);
        if (!gap && (!anchor || !equal(anchor, original2) && !equal(anchor, confirmed) || anchor.phase === "candidate-active" && !equal(view.root, cleanup.initial.root) || cleanup.seal?.state === "published" && !equal(anchor, confirmed) || cleanup.seal && cleanup.seal.state !== "published" && !equal(anchor, original2)))
          throw Error("completed predecessor cleanup anchor differs");
      }
    }
    if (Object.hasOwn(view.history, "lineage")) {
      const lineage = view.history.lineage;
      if (Object.hasOwn(plan, "menu") || !view.history.completed || !Array.isArray(lineage) || !lineage.length || lineage.length > MAX_LINUX_RETAINED_GENERATIONS || [view.root, view.stage, view.previous].some(
        (slot) => slot && Object.hasOwn(slot, "menu")
      ))
        throw Error("unsupported retained lineage");
      let prior = view.history.completed.journal;
      const transactions = /* @__PURE__ */ new Set([prior.transactionId]);
      for (let index = 0; index < lineage.length; index++) {
        const entry3 = lineage[index];
        fields2(entry3, ["archived", "base64", "sha256", "journal", "previous", "activity"]);
        if (typeof entry3.archived !== "boolean" || entry3.activity !== "inactive" || !entry3.archived && index !== lineage.length - 1 || Object.hasOwn(entry3.journal, "menu") || Object.hasOwn(entry3.previous, "menu"))
          throw Error("unsupported retained generation");
        original(
          { base64: entry3.base64, sha256: entry3.sha256, journal: entry3.journal },
          entry3.journal,
          true
        );
        const { history: _history, ...withoutHistory } = copy2(view);
        validateView({ ...withoutHistory, journal: entry3.journal }, {
          ...plan,
          transactionId: entry3.journal.transactionId
        });
        source(entry3.previous, plan.host.uid, true);
        const previous = entry3.previous;
        if (entry3.journal.phase !== "candidate-active" || transactions.has(entry3.journal.transactionId) || entry3.journal.previousSHA256 !== prior.candidateSHA256 || previous.transactionId !== prior.transactionId || previous.verifiedManifestSHA256 !== prior.candidateSHA256 || previous.installationId !== plan.installationId || previous.root !== plan.root || previous.profile !== profile(plan))
          throw Error("retained generation chain differs");
        const key = previous.identity.dev + ":" + previous.identity.ino;
        if (inodeKeys.includes(key)) throw Error("aliased retained generation");
        inodeKeys.push(key);
        transactions.add(entry3.journal.transactionId);
        prior = entry3.journal;
        if (!entry3.archived && (!equal(view.journal, entry3.journal) || !equal(view.history.journalOriginal, {
          base64: entry3.base64,
          sha256: entry3.sha256
        })))
          throw Error("current retained original differs");
      }
      const last = lineage[lineage.length - 1];
      if (last.archived && view.journal && (transactions.has(view.journal.transactionId) || view.journal.previousSHA256 !== last.journal.candidateSHA256))
        throw Error("current generation does not follow retained history");
      if (last.archived && view.journal) {
        const predecessor = (slot) => slot !== null && slot.transactionId === last.journal.transactionId && slot.verifiedManifestSHA256 === last.journal.candidateSHA256;
        const restored = predecessor(view.root) && view.previous === null;
        const retained5 = predecessor(view.previous);
        const phase = view.journal.phase;
        const bound = phase === "copying" || phase === "rolled-back" ? restored : phase === "prepared" || phase === "candidate-retained" ? restored || view.root === null && retained5 : ["old-retained", "candidate-active", "rollback-started"].includes(
          phase
        ) && retained5;
        if (!bound) throw Error("current predecessor differs from retained journal");
      }
    }
  }
  if (view.journal !== null) {
    const journal = view.journal;
    if (Buffer.byteLength(JSON.stringify(journal)) > 8192) throw Error("model journal bound");
    fields2(journal, [
      "schemaVersion",
      "root",
      "uid",
      "transactionId",
      "installationId",
      "profile",
      "candidateSHA256",
      "previousSHA256",
      "owner",
      "phase",
      ...plan.menu ? ["menu"] : []
    ]);
    if (plan.menu)
      checkedLinuxMenuJournal(
        journal.menu,
        view.history && journal.transactionId !== plan.transactionId ? completedJournalContext(plan, journal) : plan
      );
    owner(journal.owner);
    if (journal.schemaVersion !== 1 || journal.root !== plan.root || journal.uid !== plan.host.uid || journal.transactionId !== plan.transactionId && !(view.history && (view.history.completed === null || view.history.lineage?.at(-1)?.archived === false && equal(view.history.lineage.at(-1).journal, journal)) && ["install", "repair", "update"].includes(plan.action) && completedRoot(view, journal)) || journal.installationId !== plan.installationId || journal.profile !== profile(plan) || !hash2.test(journal.candidateSHA256) || !(journal.previousSHA256 === null || hash2.test(journal.previousSHA256)) || ![
      "copying",
      "prepared",
      "old-retained",
      "candidate-active",
      "candidate-confirmed",
      "rollback-started",
      "candidate-retained",
      "rolled-back"
    ].includes(journal.phase))
      throw Error("foreign model journal");
  }
  if (!historicalConfirmed && (view.journal?.phase === "candidate-confirmed" || view.history?.completed?.journal.phase === "candidate-confirmed") && !view.history?.cleanup)
    throw Error("confirmed generation lacks cleanup history");
}
function completedRoot(view, journal) {
  const retained5 = view.history?.lineage?.at(-1);
  return ["candidate-active", "candidate-confirmed"].includes(journal.phase) && (journal.phase === "candidate-confirmed" || journal.previousSHA256 === null || retained5 && equal(retained5.journal, journal)) && view.stage === null && view.previous === null && view.root !== null && view.root.transactionId === journal.transactionId && view.root.verifiedManifestSHA256 === journal.candidateSHA256 && (!journal.menu || journal.menu.phase === "applied" && view.menu?.candidate === null && view.menu?.previous === null);
}
function completedJournalContext(plan, journal) {
  return plan.menu && journal.menu ? { ...plan, menu: { ...plan.menu, selected: journal.menu.after !== null } } : plan;
}
function assertLinuxAppRollbackPreimages(view) {
  const journal = view.journal;
  if (!journal || !["candidate-active", "rollback-started", "candidate-retained", "rolled-back"].includes(
    journal.phase
  ))
    throw Error("unsupported app rollback phase");
  const candidate = (slot) => slot !== null && slot.transactionId === journal.transactionId && slot.verifiedManifestSHA256 === journal.candidateSHA256;
  const previous = (slot) => slot !== null && slot.transactionId !== journal.transactionId && slot.verifiedManifestSHA256 === journal.previousSHA256;
  const priorRetained = journal.previousSHA256 === null ? view.previous === null : previous(view.previous);
  const candidateActive = candidate(view.root) && view.stage === null && priorRetained;
  const candidateMoved = view.root === null && candidate(view.stage) && priorRetained;
  const previousRestored = candidate(view.stage) && (journal.previousSHA256 === null ? view.root === null && view.previous === null : previous(view.root) && view.previous === null);
  const valid4 = journal.phase === "candidate-active" ? candidateActive : journal.phase === "rollback-started" ? candidateActive || candidateMoved : journal.phase === "candidate-retained" ? candidateMoved || previousRestored : previousRestored;
  if (!valid4) throw Error("app rollback preimage differs");
  if (journal.menu && journal.phase !== "candidate-active" && journal.menu.phase !== "restored")
    throw Error("app and menu rollback phases differ");
}
function linuxMenuResumePhase(view, plan) {
  const journal = view.journal?.menu;
  if (!plan.menu || !journal || !view.menu || view.journal.phase !== "candidate-active")
    throw Error("menu recovery unavailable");
  const phases = journal.phase === "pending" ? [
    "pending",
    ...["create", "replace"].includes(journal.action) ? ["staged"] : journal.action === "deselect" ? ["retained"] : []
  ] : journal.phase === "staged" && ["create", "replace"].includes(journal.action) ? ["staged", journal.action === "replace" ? "retained" : "applied"] : journal.phase === "retained" && ["replace", "deselect"].includes(journal.action) ? ["retained", "applied"] : journal.phase === "applied" ? ["applied"] : [];
  for (const phase of phases) {
    try {
      assertLinuxMenuPhase(view.menu, { ...journal, phase }, plan);
      return phase;
    } catch {
    }
  }
  throw Error("menu recovery preimage differs");
}
function assertLinuxResumePreimages(view, plan) {
  const journal = view.journal;
  if (!journal || !["prepared", "old-retained", "candidate-active"].includes(journal.phase))
    throw Error("unsupported app resume phase");
  if (journal.candidateSHA256 !== view.source.verifiedManifestSHA256)
    throw Error("resume source differs");
  const expectedCandidate = {
    manifest: view.source.manifest,
    verifiedManifestSHA256: journal.candidateSHA256,
    installationId: plan.installationId,
    transactionId: journal.transactionId,
    root: plan.root,
    profile: profile(plan),
    ...journal.menu?.after ? { menu: journal.menu.after } : {}
  };
  const candidate = (slot) => slot !== null && equal({ ...slot, identity: void 0 }, { ...expectedCandidate, identity: void 0 });
  const previous = (slot) => slot !== null && slot.transactionId !== journal.transactionId && slot.verifiedManifestSHA256 === journal.previousSHA256;
  const priorRetained = journal.previousSHA256 === null ? view.previous === null : previous(view.previous);
  const beforeRetention = candidate(view.stage) && view.previous === null && (journal.previousSHA256 === null ? view.root === null : previous(view.root));
  const beforeActivation = candidate(view.stage) && view.root === null && priorRetained;
  const afterActivation = candidate(view.root) && view.stage === null && priorRetained;
  if (!(journal.phase === "prepared" ? beforeRetention || beforeActivation : journal.phase === "old-retained" ? beforeActivation || afterActivation : afterActivation))
    throw Error("app resume preimage differs");
  const prior = journal.phase === "prepared" && view.root !== null ? view.root : view.previous;
  const actions = installationActions(
    prior?.manifest.version ?? null,
    view.source.manifest.version
  );
  if (!actions.some((action) => ["install", "repair", "update"].includes(action)))
    throw Error("resume version differs");
  if (journal.phase === "candidate-active") {
    if (!plan.menu || !journal.menu || !sameLinuxMenu(
      { ...journal.menu, phase: "pending" },
      prepareLinuxMenuJournal(plan, prior?.menu ?? null, journal.menu.beforeFile)
    ))
      throw Error("menu recovery ownership differs");
    linuxMenuResumePhase(view, plan);
    return;
  }
  if (plan.menu) {
    if (journal.menu?.phase !== "pending" || !sameLinuxMenu(
      journal.menu,
      prepareLinuxMenuJournal(plan, prior?.menu ?? null, view.menu.current)
    ))
      throw Error("unsupported menu resume preimage");
    assertLinuxMenuPhase(view.menu, journal.menu, plan);
  }
}
function assertLinuxLaunchPreimages(view, plan) {
  if (!view.root || view.stage || view.root.transactionId !== plan.transactionId || view.root.verifiedManifestSHA256 !== view.source.verifiedManifestSHA256 || !equal(view.root.manifest, view.source.manifest))
    throw Error("launch payload differs");
  const cleanup = view.history?.cleanup;
  if (cleanup?.seal && cleanup.seal.state !== "published" && plan.action !== "finalize")
    throw Error("issued confirmed seal requires Finalize recovery");
  if (cleanup && cleanup.progress.phase !== "complete" && plan.action !== "finalize")
    throw Error("predecessor cleanup requires Finalize recovery");
  if (view.journal) {
    if (view.journal.phase === "candidate-confirmed") {
      if (!cleanup || cleanup.progress.phase !== "complete" || view.previous || plan.menu)
        throw Error("confirmed launch lacks complete predecessor cleanup");
    } else {
      if (view.journal.phase !== "candidate-active") throw Error("launch phase differs");
      if (cleanup && cleanup.configuration.transactionId === view.journal.transactionId) {
        if (plan.action !== "finalize") throw Error("predecessor cleanup seal pending");
      } else assertLinuxAppRollbackPreimages(view);
    }
    if (plan.menu && view.journal.menu.phase !== "applied")
      throw Error("launch menu incomplete");
  } else {
    if (view.previous) throw Error("launch retention lacks journal");
    if (plan.menu && !["unchanged", "retain-absent", "retain-foreign"].includes(
      prepareLinuxMenuJournal(plan, view.root.menu ?? null, view.menu.current).action
    ))
      throw Error("launch menu differs");
  }
}
function assertLinuxRetainedFinalizePreimages(view, plan) {
  assertLinuxLaunchPreimages(view, plan);
  const journal = view.journal, completed = view.history?.completed, parent = view.history?.cleanup;
  const publishedParent = Boolean(
    parent && completed && parent.progress.phase === "complete" && parent.progress.index === parent.entries && parent.progress.leaf === "source" && parent.seal?.state === "published" && !parent.initial.history?.cleanup && !parent.initial.history?.lineage?.length && parent.configuration.transactionId === completed.journal.transactionId && parent.configuration.installationId === plan.installationId && equal(parent.initial.root, view.previous) && equal(completed.journal, { ...parent.initial.journal, phase: "candidate-confirmed" })
  );
  if (plan.menu || view.root?.menu || view.stage || !view.previous || view.history?.lineage?.length || parent && !publishedParent || !journal || journal.phase !== "candidate-active" || journal.previousSHA256 === null || !view.history?.journalOriginal || !completed || !publishedParent && (completed.journal.previousSHA256 !== null || completed.journal.phase !== "candidate-active") || journal.previousSHA256 !== completed.journal.candidateSHA256 || view.previous.transactionId !== completed.journal.transactionId || view.previous.verifiedManifestSHA256 !== journal.previousSHA256 || journal.transactionId !== view.root.transactionId || journal.installationId !== view.root.installationId || Object.values(view.activity).some((value) => value !== "inactive"))
    throw Error("LINUX_FINALIZE_FIRST_PREDECESSOR_NO_MENU_REQUIRED");
}
function assertLinuxFinalizePreimages(view, plan) {
  if (view.history?.cleanup && (view.history.cleanup.configuration.transactionId === view.journal?.transactionId || view.journal === null && view.history.cleanup.configuration.transactionId === view.root?.transactionId)) {
    assertLinuxLaunchPreimages(view, plan);
    if (plan.menu || view.stage || view.history.lineage?.length || Object.values(view.activity).some((value) => value !== "inactive"))
      throw Error("LINUX_FINALIZE_RECOVERY_SELECTION");
  } else if (view.journal?.previousSHA256 !== null && view.journal) {
    assertLinuxRetainedFinalizePreimages(view, plan);
  } else assertLinuxInitialFinalizePreimages(view, plan);
}
function assertLinuxInitialFinalizePreimages(view, plan) {
  assertLinuxLaunchPreimages(view, plan);
  const journal = view.journal ?? view.history?.completed?.journal;
  if (plan.menu || view.root?.menu || view.stage || view.previous || view.history?.lineage?.length || Object.values(view.activity).some((value) => value !== "inactive") || !view.history || !journal || journal.phase !== "candidate-active" || journal.previousSHA256 !== null || journal.transactionId !== view.root.transactionId || journal.installationId !== view.root.installationId || journal.candidateSHA256 !== view.root.verifiedManifestSHA256 || (view.journal ? Boolean(view.history.completed) || !view.history.journalOriginal : !view.history.completed))
    throw Error("LINUX_FINALIZE_INITIAL_NO_MENU_REQUIRED");
}
function validatePlan(plan) {
  fields2(plan, [
    "host",
    "root",
    "action",
    "transactionId",
    "installationId",
    "owner",
    "consent",
    "review",
    "reviewSHA256",
    ...Object.hasOwn(plan, "menu") ? ["menu"] : []
  ]);
  validateConfiguration(plan);
  if (plan.consent !== true || !hash2.test(plan.reviewSHA256)) throw Error("model plan admission");
  validateView(plan.review, plan);
  if (plan.action === "rollback") assertLinuxAppRollbackPreimages(plan.review);
  if (plan.action === "resume") assertLinuxResumePreimages(plan.review, plan);
  if (plan.action === "launch") assertLinuxLaunchPreimages(plan.review, plan);
  if (plan.action === "finalize") assertLinuxFinalizePreimages(plan.review, plan);
  const cleanup = plan.review.history?.cleanup;
  if (cleanup) {
    const current = cleanup.configuration.transactionId === plan.review.journal?.transactionId, pending = cleanup.progress.phase !== "complete" || current && plan.review.journal?.phase === "candidate-active" || cleanup.seal && cleanup.seal.state !== "published";
    if (plan.action === "rollback" && current || !["finalize", "launch"].includes(plan.action) && pending)
      throw Error("pending predecessor cleanup requires Finalize");
  }
  if (plan.menu && plan.review.journal && !(plan.action === "resume" && plan.review.journal.phase === "candidate-active"))
    assertLinuxMenuPhase(
      plan.review.menu,
      plan.review.journal.menu,
      plan.review.history && plan.review.journal.transactionId !== plan.transactionId ? completedJournalContext(plan, plan.review.journal) : plan
    );
  if (plan.menu && plan.review.journal === null && plan.action !== "rollback") {
    if (plan.review.menu.candidate !== null || plan.review.menu.previous !== null)
      throw Error("foreign menu retention slots");
    prepareLinuxMenuJournal(plan, plan.review.root?.menu ?? null, plan.review.menu.current);
  }
  if (linuxModelReviewSHA256(plan.review) !== plan.reviewSHA256)
    throw Error("changed model review");
}
function validateConfiguration(plan) {
  fields2(plan.host, [
    "platform",
    "arch",
    "uid",
    "euid",
    "home",
    "appData",
    "sourceRoot",
    "version"
  ]);
  const host = plan.host;
  if (host.platform !== "linux" || host.arch !== "x64" || !positive(host.uid) || host.euid !== host.uid || ![plan.root, host.home, host.sourceRoot, host.appData].every(canonical) || ![plan.root, host.sourceRoot, host.appData].every(
    (item) => item !== host.home && inside3(host.home, item)
  ) || inside3(plan.root, host.sourceRoot) || inside3(host.sourceRoot, plan.root) || inside3(plan.root, host.appData) || inside3(host.appData, plan.root) || import_node_path3.default.posix.basename(plan.root).startsWith(".DiagnosticHub-") || !uuid2.test(plan.transactionId) || !uuid2.test(plan.installationId) || ![
    "install",
    "repair",
    "update",
    "rollback",
    "resume",
    "launch",
    "uninstall-current",
    "finalize"
  ].includes(plan.action))
    throw Error("model plan admission");
  owner(plan.owner);
  if (plan.owner.executable !== import_node_path3.default.posix.join(host.sourceRoot, "app/diagnostic-hub"))
    throw Error("model runtime binding");
  if (Object.hasOwn(plan, "menu")) checkedLinuxMenuChoice(plan);
}
var LinuxTransactionCore = class {
  constructor(kernel, effects, effectKind) {
    this.effectKind = effectKind;
    this.kernel = kernel;
    this.effects = effects;
  }
  effectKind;
  used = false;
  lastReturned = null;
  // Includes malformed/late resource returns; never exposed in summaries.
  lease = null;
  leaseIdentity = null;
  view = null;
  state = {
    verdict: "REFUSED",
    phase: "unstarted",
    pending: null,
    reservation: "none",
    reason: "NOT_STARTED"
  };
  kernel;
  effects;
  summary() {
    if (this.effectKind === "native-unqualified")
      return {
        modelOnly: false,
        nativeQualified: false,
        productionDispatch: false,
        ...this.state
      };
    return { modelOnly: true, ...this.state };
  }
  async call(name2, operation, retain = () => {
  }) {
    this.state.pending = name2;
    const value = await operation();
    this.lastReturned = value;
    retain(value);
    this.state.pending = null;
    return value;
  }
  async guard(plan, scope) {
    if (!this.lease || !this.leaseIdentity || !this.view) throw Error("missing model custody");
    const current = copy2(
      await this.call("current", () => this.kernel.current(this.lease.handle))
    );
    if (!equal(current, this.leaseIdentity)) throw Error("reservation identity changed");
    const observed2 = copy2(await this.call("observe", () => this.effects.observe(copy2(scope))));
    validateView(observed2, plan);
    if (!equal(observed2, this.view)) throw Error("guarded model state changed");
  }
  async run(input) {
    if (this.used) throw Error("This transaction invocation is consumed; no retry.");
    this.used = true;
    let plan;
    try {
      plan = copy2(input);
      validatePlan(plan);
      if (plan.action === "launch" || plan.action === "uninstall-current" || plan.action === "finalize")
        throw Error("operation requires its separate owned controller");
      if (this.effects.kind !== this.effectKind)
        throw Error("transaction effects kind differs");
      if (plan.menu && (typeof this.effects.menuStage !== "function" || typeof this.effects.menuMove !== "function"))
        throw Error("menu effects unavailable");
    } catch {
      this.state.reason = "ADMISSION_REFUSED";
      return this.summary();
    }
    const key = "dh-linux-" + digest2(plan.host.uid + "\0" + plan.root);
    const work = import_node_path3.default.posix.join(
      import_node_path3.default.posix.dirname(plan.root),
      ".DiagnosticHub-maintenance-" + digest2(plan.root).slice(0, 20)
    );
    const scope = {
      root: plan.root,
      stage: work + "/stage-" + plan.transactionId,
      previous: work + "/previous-" + plan.transactionId,
      source: plan.host.sourceRoot,
      uid: plan.host.uid,
      key
    };
    const wanted = { root: plan.root, uid: plan.host.uid, key, owner: copy2(plan.owner) };
    try {
      this.state.phase = "reservation";
      this.state.reservation = "unknown";
      const lease = await this.call(
        "reserve",
        () => this.kernel.acquire(copy2(wanted)),
        (value) => {
          this.lease = value;
          this.state.reservation = value === null ? "none" : "unknown";
        }
      );
      if (lease === null) {
        this.state.reason = "RESERVATION_UNAVAILABLE";
        return this.summary();
      }
      fields2(lease, ["identity", "handle"]);
      fields2(lease.identity, ["root", "uid", "key", "token", "owner"]);
      if (!lease.handle || typeof lease.handle !== "object" || !uuid2.test(lease.identity.token) || !equal({ ...lease.identity, token: void 0 }, { ...wanted, token: void 0 }))
        throw Error("foreign reservation");
      this.leaseIdentity = copy2(lease.identity);
      this.lease = { handle: lease.handle, identity: copy2(lease.identity) };
      this.state.reservation = "held";
      this.view = copy2(plan.review);
      await this.guard(plan, scope);
      if (plan.action === "rollback") await this.rollback(plan, scope);
      else if (plan.action === "resume") await this.resume(plan, scope);
      else await this.install(plan, scope);
      await this.guard(plan, scope);
      this.state.phase = "releasing";
      this.state.reservation = "unknown";
      if (await this.call(
        "release",
        () => this.kernel.release(this.lease.handle, copy2(this.leaseIdentity))
      ) !== true)
        throw Error("lease release uncertain");
      this.state.reservation = "released";
      this.lease = null;
      this.state.verdict = plan.action === "rollback" ? "ROLLED_BACK_RETAINED" : "ACTIVE_PREVIOUS_RETAINED";
      this.state.phase = plan.action === "rollback" ? "rolled-back" : "candidate-active";
      this.state.reason = "MODEL_COMPLETE";
    } catch {
      this.state.verdict = "RETAINED_UNKNOWN";
      this.state.reason = "GUARD_OR_EFFECT_UNCERTAIN";
      if (this.state.pending === "reserve" || this.state.pending === "release")
        this.state.reservation = "unknown";
    }
    return this.summary();
  }
  async journal(plan, scope, next) {
    await this.guard(plan, scope);
    const before = copy2(this.view), expected = { ...copy2(before), journal: copy2(next) };
    if (expected.history) {
      const bytes = Buffer.from(JSON.stringify(next));
      expected.history.journalOriginal = {
        base64: bytes.toString("base64"),
        sha256: (0, import_node_crypto3.createHash)("sha256").update(bytes).digest("hex")
      };
    }
    validateView(expected, plan);
    const returned = await this.call(
      "journal",
      () => this.effects.journal(copy2(scope), copy2(before), copy2(next)),
      (value) => {
        this.view = copy2(value);
      }
    );
    validateView(returned, plan);
    if (!equal(returned, expected)) throw Error("journal mutation differs");
    this.state.phase = next.phase;
  }
  async move(plan, scope, from, to) {
    await this.guard(plan, scope);
    const before = copy2(this.view);
    if (!before[from] || before[to] || from === to) throw Error("exclusive owned move refused");
    const expected = { ...copy2(before), [to]: copy2(before[from]), [from]: null };
    const returned = await this.call(
      "move",
      () => this.effects.move(copy2(scope), copy2(before), from, to),
      (value) => {
        this.view = copy2(value);
      }
    );
    validateView(returned, plan);
    if (!equal(returned, expected)) throw Error("move result differs");
  }
  async menuPhase(plan, scope, phase) {
    const journal = copy2(this.view.journal);
    if (!journal.menu) throw Error("menu journal required");
    const next = { ...journal.menu, phase };
    assertLinuxMenuPhase(this.view.menu, next, plan);
    await this.journal(plan, scope, { ...journal, menu: next });
  }
  async menuMove(plan, scope, from, to) {
    await this.guard(plan, scope);
    const before = copy2(this.view), menu = before.menu;
    if (!menu[from] || menu[to] !== null || from === to)
      throw Error("exclusive menu move refused");
    const expected = {
      ...copy2(before),
      menu: { ...copy2(menu), [from]: null, [to]: copy2(menu[from]) }
    };
    const returned = await this.call(
      "menu-move",
      () => this.effects.menuMove(copy2(scope), copy2(before), from, to),
      (value) => {
        this.view = copy2(value);
      }
    );
    validateView(returned, plan);
    if (!equal(returned, expected)) throw Error("menu move differs");
  }
  async applyMenu(plan, scope) {
    const menu = this.view.journal.menu;
    if (menu.phase !== "pending") throw Error("unsupported pending menu recovery");
    if (menu.action === "create" || menu.action === "replace") {
      await this.guard(plan, scope);
      const before = copy2(this.view), desired = desiredLinuxMenu(plan);
      if (before.menu.candidate !== null || !sameLinuxMenu(menu.after, desired.record))
        throw Error("menu stage differs");
      const returned = await this.call(
        "menu-stage",
        () => this.effects.menuStage(
          copy2(scope),
          copy2(before),
          copy2(desired.record),
          desired.text
        ),
        (value) => {
          this.view = copy2(value);
        }
      );
      validateView(returned, plan);
      const file = returned.menu.candidate;
      if (!file || file.sha256 !== desired.record.sha256 || file.bytes !== desired.record.bytes || !equal({ ...returned, menu: { ...returned.menu, candidate: null } }, before))
        throw Error("staged menu differs");
      await this.menuPhase(plan, scope, "staged");
    }
    if (menu.action === "replace" || menu.action === "deselect") {
      await this.menuMove(plan, scope, "current", "previous");
      await this.menuPhase(plan, scope, "retained");
    }
    if (menu.action === "create" || menu.action === "replace")
      await this.menuMove(plan, scope, "candidate", "current");
    await this.menuPhase(plan, scope, "applied");
  }
  async resumeMenu(plan, scope) {
    const physical = linuxMenuResumePhase(this.view, plan);
    if (physical !== this.view.journal.menu.phase)
      await this.menuPhase(plan, scope, physical);
    const menu = copy2(this.view.journal.menu);
    if (menu.phase === "pending") {
      await this.applyMenu(plan, scope);
      return;
    }
    if (menu.phase === "staged") {
      if (menu.action === "replace") {
        await this.menuMove(plan, scope, "current", "previous");
        await this.menuPhase(plan, scope, "retained");
      } else {
        await this.menuMove(plan, scope, "candidate", "current");
        await this.menuPhase(plan, scope, "applied");
        return;
      }
    }
    if (this.view.journal.menu.phase === "retained") {
      if (menu.action === "replace") await this.menuMove(plan, scope, "candidate", "current");
      await this.menuPhase(plan, scope, "applied");
    }
  }
  async rollbackMenu(plan, scope) {
    const menu = copy2(this.view.journal.menu);
    if (menu.phase === "restored") {
      if (!sameLinuxMenu(this.view.menu.current, menu.beforeFile) || this.view.menu.previous !== null)
        throw Error("restored menu differs");
      return;
    }
    if (menu.phase !== "applied") throw Error("unsupported menu recovery phase");
    if (menu.action === "create" || menu.action === "replace") {
      const current = this.view.menu.current;
      if (!current || !menu.after || current.sha256 !== menu.after.sha256 || current.bytes !== menu.after.bytes || this.view.menu.candidate !== null)
        throw Error("active menu differs");
    } else if (!sameLinuxMenu(
      this.view.menu.current,
      menu.action === "deselect" ? null : menu.beforeFile
    ))
      throw Error("unchanged menu differs");
    await this.menuPhase(plan, scope, "rollback-pending");
    if (menu.action === "create" || menu.action === "replace")
      await this.menuMove(plan, scope, "current", "candidate");
    await this.menuPhase(plan, scope, "rollback-candidate-retained");
    if (menu.action === "replace" || menu.action === "deselect")
      await this.menuMove(plan, scope, "previous", "current");
    if (!sameLinuxMenu(this.view.menu.current, menu.beforeFile) || this.view.menu.previous !== null)
      throw Error("restored menu differs");
    await this.menuPhase(plan, scope, "restored");
  }
  async install(plan, scope) {
    let before = copy2(this.view);
    if (before.stage || before.previous || !installationActions(
      before.root?.manifest.version ?? null,
      before.source.manifest.version
    ).includes(plan.action))
      throw Error("unavailable model install");
    if (before.history && before.journal !== null) {
      const pending = before.history.lineage?.at(-1);
      if (before.history.completed !== null && (!pending || pending.archived) || !completedRoot(before, before.journal) || before.journal.transactionId === plan.transactionId || !this.effects.handoff)
        throw Error("completed installation continuation unavailable");
      await this.guard(plan, scope);
      const expected = copy2(before);
      if (pending) expected.history.lineage.at(-1).archived = true;
      else
        expected.history.completed = {
          ...expected.history.journalOriginal,
          journal: copy2(before.journal)
        };
      expected.history.journalOriginal = null;
      expected.journal = null;
      validateView(expected, plan);
      const returned2 = copy2(
        await this.call("handoff", () => this.effects.handoff(copy2(scope), copy2(before)))
      );
      validateView(returned2, plan);
      if (!equal(returned2, expected)) throw Error("completed journal handoff differs");
      this.view = returned2;
      before = copy2(returned2);
    }
    if (before.history?.completed && !completedRoot(
      before,
      before.history.lineage?.at(-1)?.journal ?? before.history.completed.journal
    ))
      throw Error("completed installation recovery differs");
    if (before.journal !== null || before.stage !== null || before.previous !== null || !installationActions(
      before.root?.manifest.version ?? null,
      before.source.manifest.version
    ).includes(plan.action))
      throw Error("unavailable model install");
    if (before.root?.transactionId === plan.transactionId) throw Error("reused transaction");
    const journal = {
      schemaVersion: 1,
      root: plan.root,
      uid: plan.host.uid,
      transactionId: plan.transactionId,
      installationId: plan.installationId,
      profile: profile(plan),
      candidateSHA256: before.source.verifiedManifestSHA256,
      previousSHA256: before.root?.verifiedManifestSHA256 ?? null,
      owner: copy2(plan.owner),
      phase: "copying",
      ...plan.menu ? {
        menu: prepareLinuxMenuJournal(
          plan,
          before.root?.menu ?? null,
          before.menu.current
        )
      } : {}
    };
    if (plan.menu && (before.menu.candidate !== null || before.menu.previous !== null))
      throw Error("foreign retained menu slots");
    await this.journal(plan, scope, journal);
    await this.guard(plan, scope);
    const guard = copy2(this.view), payload = {
      manifest: copy2(before.source.manifest),
      verifiedManifestSHA256: before.source.verifiedManifestSHA256,
      installationId: plan.installationId,
      transactionId: plan.transactionId,
      root: plan.root,
      profile: profile(plan),
      ...journal.menu?.after ? { menu: copy2(journal.menu.after) } : {}
    };
    const returned = await this.call(
      "stage",
      () => this.effects.stage(copy2(scope), copy2(guard), copy2(payload)),
      (value) => {
        this.view = copy2(value);
      }
    );
    validateView(returned, plan);
    if (!returned.stage || !equal(
      { ...returned.stage, identity: void 0 },
      { ...payload, identity: void 0 }
    ) || !equal({ ...returned, stage: null }, guard))
      throw Error("staged payload differs");
    await this.journal(plan, scope, { ...journal, phase: "prepared" });
    if (before.root) await this.move(plan, scope, "root", "previous");
    await this.journal(plan, scope, { ...journal, phase: "old-retained" });
    await this.move(plan, scope, "stage", "root");
    await this.journal(plan, scope, { ...journal, phase: "candidate-active" });
    if (plan.menu) await this.applyMenu(plan, scope);
  }
  async resume(plan, scope) {
    assertLinuxResumePreimages(this.view, plan);
    const journal = copy2(this.view.journal);
    if (journal.phase === "candidate-active") {
      await this.resumeMenu(plan, scope);
      return;
    }
    if (journal.phase === "prepared") {
      if (this.view.root !== null) await this.move(plan, scope, "root", "previous");
      await this.journal(plan, scope, { ...journal, phase: "old-retained" });
    }
    if (this.view.stage !== null) await this.move(plan, scope, "stage", "root");
    await this.journal(plan, scope, { ...journal, phase: "candidate-active" });
    if (plan.menu) await this.applyMenu(plan, scope);
  }
  async rollback(plan, scope) {
    assertLinuxAppRollbackPreimages(this.view);
    const view = copy2(this.view), originalJournal2 = view.journal;
    if (!originalJournal2 || !["candidate-active", "rollback-started", "candidate-retained", "rolled-back"].includes(
      originalJournal2.phase
    ))
      throw Error("unsupported recovery phase");
    if (plan.menu) await this.rollbackMenu(plan, scope);
    const journal = plan.menu ? copy2(this.view.journal) : originalJournal2;
    const candidate = (slot) => slot && slot.transactionId === journal.transactionId && slot.verifiedManifestSHA256 === journal.candidateSHA256;
    const previous = (slot) => slot && slot.transactionId !== journal.transactionId && slot.verifiedManifestSHA256 === journal.previousSHA256;
    if (journal.phase === "rolled-back") {
      if (!candidate(view.stage) || view.previous || (journal.previousSHA256 === null ? view.root !== null : !previous(view.root)))
        throw Error("rollback completion differs");
      return;
    }
    if (journal.phase === "candidate-active" || journal.phase === "rollback-started") {
      if (candidate(view.root) && !view.stage && (journal.previousSHA256 === null ? view.previous === null : previous(view.previous))) {
        await this.journal(plan, scope, { ...journal, phase: "rollback-started" });
        await this.move(plan, scope, "root", "stage");
      } else if (journal.phase !== "rollback-started" || view.root || !candidate(view.stage) || (journal.previousSHA256 === null ? view.previous !== null : !previous(view.previous)))
        throw Error("rollback slots differ");
      await this.journal(plan, scope, { ...journal, phase: "candidate-retained" });
    }
    const latest = this.view;
    if (!candidate(latest.stage) || (journal.previousSHA256 === null ? latest.root !== null || latest.previous !== null : !(latest.root === null && previous(latest.previous) || previous(latest.root) && latest.previous === null)))
      throw Error("retained candidate or previous differs");
    if (latest.previous) await this.move(plan, scope, "previous", "root");
    await this.journal(plan, scope, { ...journal, phase: "rolled-back" });
  }
};
function createLinuxNativeTransaction(kernel, effects) {
  const transaction = new LinuxTransactionCore(kernel, effects, "native-unqualified");
  const summary = () => ({
    ...transaction.summary(),
    modelOnly: false,
    nativeQualified: false,
    productionDispatch: false
  });
  return Object.freeze({
    run: async (plan) => {
      await transaction.run(plan);
      return summary();
    },
    summary
  });
}
function checkedLinuxModelPlan(input) {
  const plan = copy2(input);
  validatePlan(plan);
  return plan;
}
function checkedLinuxModelView(input, plan) {
  const view = copy2(input);
  validateView(view, plan);
  return view;
}
function checkedLinuxModelConfiguration(input) {
  const selected = copy2(input);
  fields2(selected, [
    "host",
    "root",
    "action",
    "transactionId",
    "installationId",
    "owner",
    ...Object.hasOwn(selected, "menu") ? ["menu"] : []
  ]);
  validateConfiguration(selected);
  return selected;
}

// ../hub/electron/linux-initial-uninstall.ts
var import_node_path4 = __toESM(require("node:path"));
var import_node_crypto4 = require("node:crypto");
var clone2 = (value) => JSON.parse(JSON.stringify(value));
var hash3 = (value) => (0, import_node_crypto4.createHash)("sha256").update(value).digest("hex");
var compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var metadata = [INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER];
var SNAPSHOT_CAP = MAX_INSTALLATION_MANIFEST_BYTES * 6 + 131072;
var retained = /* @__PURE__ */ new Set();
var owners = /* @__PURE__ */ new WeakMap();
function fields3(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some((key) => !keys.includes(key)))
    throw Error("LINUX_UNINSTALL_GRAMMAR");
}
function sameEntry(info, entry3) {
  return !info.isSymbolicLink() && info.dev === entry3.dev && info.ino === entry3.ino && info.uid === entry3.uid && info.mode === entry3.mode && (entry3.kind === "file" ? info.isFile() && info.nlink === 1 && info.size === entry3.bytes : info.isDirectory() && info.nlink > 0);
}
function entry(relative, info, kind, sha256) {
  if (info.isSymbolicLink() || !Number.isSafeInteger(info.dev) || info.dev < 0 || !Number.isSafeInteger(info.ino) || info.ino <= 0 || (info.mode & 3602) !== 0 || kind === "file" && (!info.isFile() || info.nlink !== 1) || kind === "directory" && !info.isDirectory())
    throw Error("LINUX_UNINSTALL_ENTRY");
  return {
    path: relative,
    kind,
    dev: info.dev,
    ino: info.ino,
    uid: info.uid,
    mode: info.mode,
    ...kind === "file" ? { bytes: info.size, sha256 } : {}
  };
}
function originalJournal(view) {
  const journal = view.journal ?? view.history?.completed?.journal, original = view.journal ? view.history?.journalOriginal : view.history?.completed;
  if (!journal || !original) throw Error("LINUX_UNINSTALL_INITIAL_NO_MENU_REQUIRED");
  return {
    journal,
    original,
    name: view.journal ? "journal.json" : "completed-journal.json"
  };
}
function initial(view, configuration) {
  checkedLinuxModelView(view, configuration);
  const current = view.root, { journal } = originalJournal(view);
  if (configuration.menu || current?.menu || !current || view.stage || view.previous || Object.values(view.activity).some((state) => state !== "inactive") || journal.transactionId !== current.transactionId || journal.candidateSHA256 !== current.verifiedManifestSHA256 || (view.journal ? Boolean(view.history?.completed) : view.history?.journalOriginal !== null) || view.history?.lineage?.length)
    throw Error("LINUX_UNINSTALL_INITIAL_NO_MENU_REQUIRED");
  if (journal.phase === "candidate-confirmed") {
    const cleanup = view.history?.cleanup;
    if (journal.previousSHA256 === null || !cleanup || cleanup.configuration.transactionId !== journal.transactionId || cleanup.configuration.installationId !== current.installationId || cleanup.progress.phase !== "complete" || cleanup.progress.index !== cleanup.entries || cleanup.progress.leaf !== "source" || cleanup.seal?.state !== "published" || cleanup.initial.history?.cleanup?.initial.history?.cleanup || cleanup.initial.history?.lineage?.length || cleanup.initial.journal?.transactionId !== journal.transactionId || cleanup.initial.journal.phase !== "candidate-active" || cleanup.initial.journal.previousSHA256 !== journal.previousSHA256 || cleanup.initial.root?.verifiedManifestSHA256 !== current.verifiedManifestSHA256 || cleanup.initial.root.installationId !== current.installationId || cleanup.initial.root.profile !== current.profile)
      throw Error("LINUX_UNINSTALL_CONFIRMED_CLEANUP_REQUIRED");
    const parent = cleanup.initial.history?.cleanup;
    if (parent && (parent.configuration.menu || parent.initial.root?.menu || !parent.initial.root || parent.initial.history?.cleanup || parent.initial.history?.lineage?.length || parent.progress.phase !== "complete" || parent.progress.index !== parent.entries || parent.progress.leaf !== "source" || parent.seal?.state !== "published" || parent.configuration.transactionId !== cleanup.initial.history?.completed?.journal.transactionId || parent.configuration.installationId !== current.installationId || parent.initial.root.profile !== current.profile || parent.initial.root.verifiedManifestSHA256 !== journal.previousSHA256))
      throw Error("LINUX_UNINSTALL_CONFIRMED_PARENT_REQUIRED");
    return true;
  }
  if (journal.phase !== "candidate-active" || journal.previousSHA256 !== null || view.history?.cleanup)
    throw Error("LINUX_UNINSTALL_INITIAL_NO_MENU_REQUIRED");
  return false;
}
function createLinuxInitialUninstall(io) {
  const configuration = clone2(io.configuration()), root2 = configuration.root;
  const work = import_node_path4.default.posix.join(
    import_node_path4.default.posix.dirname(root2),
    ".DiagnosticHub-maintenance-" + hash3(root2).slice(0, 20)
  );
  const removal = work + "-uninstall", payload = removal + "/payload", disposal = removal + "/disposal";
  const snapshotFile = removal + "/snapshot.json", progressFile = removal + "/state.json";
  const savedMaintenance = removal + "/original-maintenance";
  let used = false, lease = null, primarySet = false, primary;
  let pending = null, lastReturn;
  const owner2 = Object.freeze({});
  owners.set(owner2, { io, state: () => ({ lease, primary, primarySet, pending, lastReturn }) });
  retained.add(owner2);
  const adopt = async (name2, operation) => {
    pending = name2;
    try {
      const value = await operation();
      lastReturn = value;
      pending = null;
      return value;
    } catch (error) {
      if (!primarySet) {
        primarySet = true;
        primary = error;
      }
      throw error;
    }
  };
  const source2 = (snapshot) => {
    const observed2 = io.source();
    if (JSON.stringify(snapshot.host) !== JSON.stringify(io.configuration().host) || observed2.verifiedManifestSHA256 !== snapshot.initial.source.verifiedManifestSHA256)
      throw Error("LINUX_UNINSTALL_SOURCE_CHANGED");
  };
  const checkItem = (file, wanted, bytes = true) => {
    const info = io.stat(file);
    if (!sameEntry(info, wanted) || info.uid !== configuration.host.uid || bytes && wanted.kind === "file" && io.hash(file, wanted.bytes) !== wanted.sha256)
      throw Error("LINUX_UNINSTALL_CHANGED");
  };
  const parse = (file, cap) => {
    const raw = io.read(file, cap), value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (!Buffer.from(JSON.stringify(value)).equals(raw))
      throw Error("LINUX_UNINSTALL_PARTIAL_STATE");
    return { value, raw };
  };
  const snapshotCheck = (snapshot, liveSource = true) => {
    fields3(snapshot, [
      "schemaVersion",
      "root",
      "host",
      "removalOwner",
      "initial",
      "entries",
      "maintenance",
      "originals",
      ...Object.hasOwn(snapshot, "confirmedCleanup") ? ["confirmedCleanup"] : []
    ]);
    if (snapshot.schemaVersion !== 1 || snapshot.root !== root2 || !Array.isArray(snapshot.entries) || snapshot.entries.length > 20010 || !snapshot.entries.length || !Array.isArray(snapshot.originals) || snapshot.originals.length !== 3)
      throw Error("LINUX_UNINSTALL_SNAPSHOT");
    const selected = checkedLinuxModelConfiguration({
      ...configuration,
      // The installer journal's actor can differ from the actual remover. Preserve the
      // remover's own historical host/runtime pair; live IO/lease still uses the current owner.
      host: snapshot.host,
      owner: snapshot.removalOwner,
      installationId: snapshot.initial.root.installationId,
      transactionId: originalJournal(snapshot.initial).journal.transactionId
    });
    const confirmed = initial(snapshot.initial, selected);
    if (confirmed !== Object.hasOwn(snapshot, "confirmedCleanup"))
      throw Error("LINUX_UNINSTALL_CONFIRMED_SNAPSHOT_REQUIRED");
    const originals = /* @__PURE__ */ new Map();
    for (const original of snapshot.originals) {
      fields3(original, ["path", "base64", "sha256"]);
      const bytes = Buffer.from(original.base64, "base64");
      if (!metadata.includes(original.path) || originals.has(original.path) || !bytes.length || bytes.toString("base64") !== original.base64 || hash3(bytes) !== original.sha256)
        throw Error("LINUX_UNINSTALL_ORIGINAL");
      originals.set(original.path, bytes);
    }
    const decode = (name2) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(originals.get(name2)));
    const release = validateInstallationManifest(decode(INSTALLATION_MANIFEST));
    const record2 = validateInstallationRecord(decode(INSTALLATION_RECORD));
    const actualOwner = decode(SETUP_OWNER), current = snapshot.initial.root;
    fields3(actualOwner, [
      "schemaVersion",
      "product",
      "root",
      "installationId",
      "transactionId",
      "options",
      "integrations"
    ]);
    fields3(actualOwner.options, ["startMenu", "desktop", "launch"]);
    if (JSON.stringify(release) !== JSON.stringify(current.manifest) || hash3(originals.get(INSTALLATION_MANIFEST)) !== current.verifiedManifestSHA256 || record2.manifestSHA256 !== current.verifiedManifestSHA256 || record2.profile !== "dedicated" || record2.installationId !== current.installationId || actualOwner.schemaVersion !== 1 || actualOwner.product !== INSTALLATION_PRODUCT || actualOwner.root !== root2 || actualOwner.installationId !== current.installationId || actualOwner.transactionId !== current.transactionId || !Array.isArray(actualOwner.integrations) || actualOwner.integrations.length || Object.values(actualOwner.options).some((value) => value !== false))
      throw Error("LINUX_UNINSTALL_ORIGINAL_BINDING");
    fields3(snapshot.maintenance, ["path", "kind", "dev", "ino", "uid", "mode"]);
    if (snapshot.maintenance.path !== "" || snapshot.maintenance.kind !== "directory" || snapshot.maintenance.uid !== configuration.host.uid || !Number.isSafeInteger(snapshot.maintenance.dev) || snapshot.maintenance.dev < 0 || !Number.isSafeInteger(snapshot.maintenance.ino) || snapshot.maintenance.ino <= 0 || (snapshot.maintenance.mode & 4095) !== 448)
      throw Error("LINUX_UNINSTALL_MAINTENANCE_IDENTITY");
    const required = new Map(
      snapshot.initial.root.manifest.files.map((file) => [file.path, file])
    );
    const dirs = /* @__PURE__ */ new Set([""]);
    for (const name2 of [...required.keys(), ...metadata]) {
      let parent = import_node_path4.default.posix.dirname(name2);
      while (parent !== ".") {
        dirs.add(parent);
        parent = import_node_path4.default.posix.dirname(parent);
      }
    }
    const names = /* @__PURE__ */ new Set();
    for (const item of snapshot.entries) {
      fields3(item, [
        "path",
        "kind",
        "dev",
        "ino",
        "uid",
        "mode",
        ...item.kind === "file" ? ["bytes", "sha256"] : []
      ]);
      if (typeof item.path !== "string" || names.has(item.path) || item.uid !== configuration.host.uid || !Number.isSafeInteger(item.dev) || item.dev < 0 || !Number.isSafeInteger(item.ino) || item.ino <= 0 || !Number.isInteger(item.mode) || (item.mode & 3602) !== 0)
        throw Error("LINUX_UNINSTALL_SNAPSHOT_ENTRY");
      names.add(item.path);
      if (item.kind === "directory") {
        if (!dirs.delete(item.path)) throw Error("LINUX_UNINSTALL_DIRECTORY_PLAN");
      } else if (item.kind === "file") {
        const known = required.get(item.path), original = originals.get(item.path);
        if (known ? known.kind !== "file" || known.bytes !== item.bytes || known.sha256 !== item.sha256 : !original || original.length !== item.bytes || hash3(original) !== item.sha256)
          throw Error("LINUX_UNINSTALL_FILE_PLAN");
        required.delete(item.path);
      } else throw Error("LINUX_UNINSTALL_ENTRY_KIND");
    }
    if (dirs.size || required.size || !metadata.every((name2) => names.has(name2)))
      throw Error("LINUX_UNINSTALL_INCOMPLETE_PLAN");
    const order = [...snapshot.entries].sort(
      (a, b) => a.kind !== b.kind ? a.kind === "file" ? -1 : 1 : a.kind === "file" ? compare(a.path, b.path) : b.path.split("/").length - a.path.split("/").length || compare(b.path, a.path)
    );
    const withoutRoot = order.filter((item) => item.path !== "");
    const rootEntry = snapshot.entries.find((item) => item.path === "");
    if (JSON.stringify([...withoutRoot, rootEntry]) !== JSON.stringify(snapshot.entries))
      throw Error("LINUX_UNINSTALL_ORDER");
    if (snapshot.host.uid !== configuration.host.uid || snapshot.host.home !== configuration.host.home)
      throw Error("LINUX_UNINSTALL_HOST_CHANGED");
    if (liveSource) source2(snapshot);
    if (confirmed) confirmedShape(snapshot);
  };
  const ledgerFiles = [
    "original-completed-journal.json",
    "original-journal.json",
    "seal-intent.json",
    "snapshot.json",
    "state.json",
    "unconfirmed-journal.json"
  ];
  const sameRecorded = (a, b) => ["kind", "dev", "ino", "uid", "mode", "bytes", "sha256"].every(
    (key) => a[key] === b[key]
  );
  const confirmedLedgerShape = (retained5, cleanup, anchorName, anchorOriginal) => {
    fields3(retained5, ["entries", "anchor"]);
    if (!Array.isArray(retained5.entries) || retained5.entries.length !== ledgerFiles.length + 2)
      throw Error("LINUX_UNINSTALL_CONFIRMED_INVENTORY");
    const names = [...ledgerFiles, "disposal", ""], seen = /* @__PURE__ */ new Set(), prior = cleanup.initial.history;
    for (const [index, item] of retained5.entries.entries()) {
      const file = index < ledgerFiles.length;
      fields3(item, [
        "path",
        "kind",
        "dev",
        "ino",
        "uid",
        "mode",
        ...file ? ["bytes", "sha256"] : []
      ]);
      const key = item.dev + ":" + item.ino;
      if (item.path !== names[index] || item.kind !== (file ? "file" : "directory") || !Number.isSafeInteger(item.dev) || item.dev < 0 || !Number.isSafeInteger(item.ino) || item.ino <= 0 || seen.has(key) || item.uid !== configuration.host.uid || item.mode !== (file ? 33152 : 16832) || file && (!Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > (item.path === "snapshot.json" ? SNAPSHOT_CAP : 8192) || typeof item.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.sha256)))
        throw Error("LINUX_UNINSTALL_CONFIRMED_ENTRY");
      seen.add(key);
    }
    const expected = /* @__PURE__ */ new Map([
      ["snapshot.json", cleanup.snapshotSHA256],
      ["seal-intent.json", cleanup.seal.intentSHA256],
      ["original-journal.json", prior.journalOriginal.sha256],
      ["unconfirmed-journal.json", prior.journalOriginal.sha256],
      ["original-completed-journal.json", prior.completed.sha256]
    ]);
    for (const item of retained5.entries)
      if (expected.has(item.path) && item.sha256 !== expected.get(item.path))
        throw Error("LINUX_UNINSTALL_CONFIRMED_ORIGINAL");
    const anchor = retained5.anchor;
    fields3(anchor, ["path", "kind", "dev", "ino", "uid", "mode", "bytes", "sha256"]);
    if (anchor.path !== anchorName || anchor.kind !== "file" || anchor.mode !== 33152 || anchor.uid !== configuration.host.uid || !Number.isSafeInteger(anchor.dev) || anchor.dev < 0 || !Number.isSafeInteger(anchor.ino) || anchor.ino <= 0 || seen.has(anchor.dev + ":" + anchor.ino) || anchor.bytes !== Buffer.from(anchorOriginal.base64, "base64").length || anchor.sha256 !== anchorOriginal.sha256)
      throw Error("LINUX_UNINSTALL_CONFIRMED_ANCHOR");
  };
  const confirmedShape = (snapshot) => {
    const retained5 = snapshot.confirmedCleanup, cleanup = snapshot.initial.history.cleanup, parent = cleanup.initial.history?.cleanup, journal = originalJournal(snapshot.initial);
    fields3(retained5, ["entries", "anchor", ...parent ? ["parent"] : []]);
    confirmedLedgerShape(
      { entries: retained5.entries, anchor: retained5.anchor },
      cleanup,
      journal.name,
      journal.original
    );
    if (parent) {
      confirmedLedgerShape(
        retained5.parent,
        parent,
        "completed-journal.json",
        cleanup.initial.history.completed
      );
      const kept = retained5.entries.find(
        (item) => item.path === "original-completed-journal.json"
      );
      if (!sameRecorded(retained5.parent.anchor, kept))
        throw Error("LINUX_UNINSTALL_CONFIRMED_PARENT_ANCHOR");
    }
  };
  const confirmedLedgerReadback = (retained5, cleanup, anchorFile, anchorOriginal, parent) => {
    const ledger = work + "-finalize-" + cleanup.configuration.transactionId, allowed = [...ledgerFiles, "disposal"].sort();
    if (JSON.stringify(io.names(ledger, allowed.length + 1).sort()) !== JSON.stringify(allowed) || io.names(ledger + "/disposal", 1).length)
      throw Error("LINUX_UNINSTALL_CONFIRMED_FOREIGN_CONTENT");
    for (const item of retained5.entries)
      checkItem(ledger + (item.path ? "/" + item.path : ""), item);
    const readOriginal = (name2, cap = 8192) => {
      const expected = retained5.entries.find((item) => item.path === name2), raw = io.read(ledger + "/" + name2, cap);
      if (raw.length !== expected.bytes || hash3(raw) !== expected.sha256)
        throw Error("LINUX_UNINSTALL_CONFIRMED_ORIGINAL_CHANGED");
      checkItem(ledger + "/" + name2, expected);
      return raw;
    };
    const decode = (raw) => {
      const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
      if (!Buffer.from(JSON.stringify(value)).equals(raw))
        throw Error("LINUX_UNINSTALL_CONFIRMED_PARTIAL_RECORD");
      return value;
    };
    const originalSnapshot = decode(readOriginal("snapshot.json", SNAPSHOT_CAP)), state = decode(readOriginal("state.json")), intent = decode(readOriginal("seal-intent.json"));
    fields3(originalSnapshot, [
      "schemaVersion",
      "configuration",
      "initial",
      "entries",
      "originals",
      ...parent ? ["parent"] : []
    ]);
    if (originalSnapshot.schemaVersion !== 1 || JSON.stringify(originalSnapshot.configuration) !== JSON.stringify(cleanup.configuration) || linuxModelReviewSHA256(originalSnapshot.initial) !== linuxModelReviewSHA256(cleanup.initial) || !Array.isArray(originalSnapshot.entries) || originalSnapshot.entries.length !== cleanup.entries || parent && JSON.stringify(originalSnapshot.parent) !== JSON.stringify(parent))
      throw Error("LINUX_UNINSTALL_CONFIRMED_SNAPSHOT_CHANGED");
    fields3(state, ["schemaVersion", "snapshotSHA256", "phase", "index", "leaf"]);
    if (state.schemaVersion !== 1 || state.snapshotSHA256 !== cleanup.snapshotSHA256 || state.phase !== "complete" || state.index !== cleanup.entries || state.leaf !== "source")
      throw Error("LINUX_UNINSTALL_CONFIRMED_INCOMPLETE");
    fields3(intent, [
      "schemaVersion",
      "root",
      "installationId",
      "transactionId",
      "uid",
      "snapshotSHA256",
      "original",
      "staged"
    ]);
    if (intent.schemaVersion !== 1 || intent.root !== root2 || intent.uid !== configuration.host.uid || intent.installationId !== cleanup.configuration.installationId || intent.transactionId !== cleanup.configuration.transactionId || intent.snapshotSHA256 !== cleanup.snapshotSHA256)
      throw Error("LINUX_UNINSTALL_CONFIRMED_INTENT_CHANGED");
    fields3(intent.original, ["path", "kind", "dev", "ino", "uid", "mode", "bytes", "sha256"]);
    fields3(intent.staged, ["path", "kind", "dev", "ino", "uid", "mode", "bytes", "sha256"]);
    const old = retained5.entries.find((item) => item.path === "unconfirmed-journal.json");
    if (intent.original.path !== "journal.json" || intent.staged.path !== "confirmed-journal.json" || !sameRecorded(intent.original, old) || !sameRecorded(intent.staged, retained5.anchor))
      throw Error("LINUX_UNINSTALL_CONFIRMED_INTENT_ANCHOR");
    const before = cleanup.initial.history;
    if (readOriginal("original-journal.json").toString("base64") !== before.journalOriginal.base64 || readOriginal("unconfirmed-journal.json").toString("base64") !== before.journalOriginal.base64 || readOriginal("original-completed-journal.json").toString("base64") !== before.completed.base64)
      throw Error("LINUX_UNINSTALL_CONFIRMED_HISTORY_CHANGED");
    checkItem(anchorFile, retained5.anchor);
    if (io.read(anchorFile, 8192).toString("base64") !== anchorOriginal.base64)
      throw Error("LINUX_UNINSTALL_CONFIRMED_ANCHOR_CHANGED");
    checkItem(anchorFile, retained5.anchor);
    checkItem(ledger, retained5.entries.at(-1));
    checkItem(ledger + "/disposal", retained5.entries.at(-2));
    if (JSON.stringify(io.names(ledger, allowed.length + 1).sort()) !== JSON.stringify(allowed) || io.names(ledger + "/disposal", 1).length)
      throw Error("LINUX_UNINSTALL_CONFIRMED_FOREIGN_CONTENT");
  };
  const confirmedReadback = (snapshot, maintenanceDirectory) => {
    if (!snapshot.confirmedCleanup) return;
    confirmedShape(snapshot);
    const retained5 = snapshot.confirmedCleanup, cleanup = snapshot.initial.history.cleanup, journal = originalJournal(snapshot.initial);
    confirmedLedgerReadback(
      retained5,
      cleanup,
      maintenanceDirectory + "/" + journal.name,
      journal.original,
      retained5.parent
    );
    if (retained5.parent) {
      const ledger = work + "-finalize-" + cleanup.configuration.transactionId;
      confirmedLedgerReadback(
        retained5.parent,
        cleanup.initial.history.cleanup,
        ledger + "/original-completed-journal.json",
        cleanup.initial.history.completed
      );
      const anchorFile = maintenanceDirectory + "/" + journal.name;
      checkItem(anchorFile, retained5.anchor);
      if (io.read(anchorFile, 8192).toString("base64") !== journal.original.base64)
        throw Error("LINUX_UNINSTALL_CONFIRMED_ANCHOR_CHANGED");
      checkItem(anchorFile, retained5.anchor);
    }
  };
  const captureConfirmed = (view) => {
    const cleanup = view.history.cleanup, ledger = work + "-finalize-" + cleanup.configuration.transactionId, journal = originalJournal(view), entries = ledgerFiles.map((name2) => {
      const file2 = ledger + "/" + name2, info2 = io.stat(file2);
      entry(name2, info2, "file");
      if (info2.uid !== configuration.host.uid || info2.mode !== 33152 || !Number.isSafeInteger(info2.size) || info2.size < 1 || info2.size > (name2 === "snapshot.json" ? SNAPSHOT_CAP : 8192))
        throw Error("LINUX_UNINSTALL_CONFIRMED_ENTRY");
      return entry(name2, info2, "file", io.hash(file2, info2.size));
    });
    entries.push(entry("disposal", io.stat(ledger + "/disposal"), "directory"));
    entries.push(entry("", io.stat(ledger), "directory"));
    const file = work + "/" + journal.name, info = io.stat(file);
    entry(journal.name, info, "file");
    if (info.uid !== configuration.host.uid || info.mode !== 33152 || !Number.isSafeInteger(info.size) || info.size < 1 || info.size > 8192 || info.size !== Buffer.from(journal.original.base64, "base64").length)
      throw Error("LINUX_UNINSTALL_CONFIRMED_ANCHOR");
    const retained5 = {
      entries,
      anchor: entry(journal.name, info, "file", io.hash(file, info.size))
    };
    if (cleanup.initial.history?.cleanup) {
      const raw = io.read(ledger + "/snapshot.json", SNAPSHOT_CAP);
      if (hash3(raw) !== cleanup.snapshotSHA256)
        throw Error("LINUX_UNINSTALL_CONFIRMED_SNAPSHOT_CHANGED");
      const persisted = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
      retained5.parent = clone2(persisted.parent);
    }
    return retained5;
  };
  const activity = (paths = [payload, disposal]) => {
    if (Object.values(io.activity(paths)).some((value) => value !== "inactive"))
      throw Error("LINUX_UNINSTALL_BUSY_OR_UNKNOWN");
  };
  const makeSnapshot = async () => {
    const prepared = await io.initial();
    const confirmed = initial(prepared.view, prepared.configuration);
    const files = prepared.view.root.manifest.files.map((file) => file.path);
    const originals = metadata.map((name2) => {
      const bytes = io.read(root2 + "/" + name2, MAX_INSTALLATION_MANIFEST_BYTES, false);
      return { path: name2, base64: bytes.toString("base64"), sha256: hash3(bytes) };
    });
    const allFiles = [...files, ...metadata].sort(), directories = /* @__PURE__ */ new Set([""]);
    for (const name2 of allFiles) {
      let p = import_node_path4.default.posix.dirname(name2);
      while (p !== ".") {
        directories.add(p);
        p = import_node_path4.default.posix.dirname(p);
      }
    }
    const entries = allFiles.map((name2) => {
      const info = io.stat(root2 + "/" + name2);
      return entry(name2, info, "file", io.hash(root2 + "/" + name2, info.size));
    });
    for (const name2 of [...directories].filter(Boolean).sort((a, b) => b.split("/").length - a.split("/").length || compare(b, a)))
      entries.push(entry(name2, io.stat(root2 + "/" + name2), "directory"));
    entries.push(entry("", io.stat(root2), "directory"));
    const snapshot = {
      schemaVersion: 1,
      root: root2,
      host: clone2(prepared.configuration.host),
      removalOwner: clone2(prepared.configuration.owner),
      initial: clone2(prepared.view),
      entries,
      maintenance: entry("", io.stat(work), "directory"),
      originals,
      ...confirmed ? { confirmedCleanup: captureConfirmed(prepared.view) } : {}
    };
    const fresh2 = await io.initial();
    if (linuxModelReviewSHA256(fresh2.view) !== linuxModelReviewSHA256(prepared.view))
      throw Error("LINUX_UNINSTALL_REVIEW_CHANGED");
    snapshotCheck(snapshot);
    confirmedReadback(snapshot, work);
    return snapshot;
  };
  const validateProgress = (progress, snapshot, raw) => {
    fields3(progress, ["schemaVersion", "snapshotSHA256", "phase", "index", "leaf"]);
    if (progress.schemaVersion !== 1 || progress.snapshotSHA256 !== hash3(raw) || ![
      "prepared",
      "root-issued",
      "root-retained",
      "maintenance-issued",
      "deleting",
      "complete"
    ].includes(progress.phase) || !["source", "move-issued", "staged", "unlink-issued"].includes(progress.leaf) || !Number.isInteger(progress.index) || progress.index < 0 || progress.index > snapshot.entries.length || progress.index === snapshot.entries.length && progress.leaf !== "source" || progress.phase !== "deleting" && progress.phase !== "complete" && (progress.index !== 0 || progress.leaf !== "source") || progress.phase === "complete" && (progress.index !== snapshot.entries.length || progress.leaf !== "source"))
      throw Error("LINUX_UNINSTALL_PROGRESS");
  };
  const remaining = (snapshot, progress, hashes) => {
    const current = snapshot.entries[progress.index];
    const staged = io.maybe(disposal + "/entry");
    const from = current ? io.maybe(payload + (current.path ? "/" + current.path : "")) : null;
    if (current && (progress.leaf === "source" ? !from || staged : progress.leaf === "move-issued" ? Boolean(from) === Boolean(staged) : progress.leaf === "staged" ? from || !staged : Boolean(from)))
      throw Error("LINUX_UNINSTALL_LEAF_BOUNDARY");
    if (staged && (!current || progress.leaf === "source"))
      throw Error("LINUX_UNINSTALL_FOREIGN_DISPOSAL");
    if (staged) checkItem(disposal + "/entry", current, hashes);
    const wanted = new Map(
      snapshot.entries.slice(progress.index).map((item) => [item.path, item])
    );
    const seen = /* @__PURE__ */ new Set();
    if (io.maybe(payload)) {
      const visit = (relative) => {
        const file = payload + (relative ? "/" + relative : ""), item = wanted.get(relative);
        if (!item) throw Error("LINUX_UNINSTALL_FOREIGN_CONTENT");
        checkItem(file, item, hashes);
        seen.add(relative);
        if (item.kind === "directory")
          for (const name2 of io.names(file, 20010))
            visit(relative ? relative + "/" + name2 : name2);
      };
      visit("");
    }
    for (const [name2, item] of wanted)
      if (!seen.has(name2)) {
        if (item !== current || !staged && progress.leaf !== "unlink-issued")
          throw Error("LINUX_UNINSTALL_MISSING_ENTRY");
      }
    if (staged && current && seen.has(current.path))
      throw Error("LINUX_UNINSTALL_DOUBLE_ENTRY");
    if (io.names(disposal, 2).some((name2) => name2 !== "entry"))
      throw Error("LINUX_UNINSTALL_FOREIGN_DISPOSAL");
  };
  const stored = (hashes = true, completedOnly = false, location = removal) => {
    const payload2 = location + "/payload", disposal2 = location + "/disposal", savedMaintenance2 = location + "/original-maintenance";
    const names = io.names(location, 6);
    if (names.some(
      (name2) => ![
        "snapshot.json",
        "state.json",
        "payload",
        "disposal",
        "original-maintenance"
      ].includes(name2)
    ))
      throw Error("LINUX_UNINSTALL_FOREIGN_STATE");
    const saved = parse(location + "/snapshot.json", SNAPSHOT_CAP);
    snapshotCheck(saved.value, !completedOnly);
    const state = parse(location + "/state.json", 8192);
    validateProgress(state.value, saved.value, saved.raw);
    if (completedOnly && state.value.phase !== "complete")
      throw Error("LINUX_UNINSTALL_PENDING");
    activity([payload2, disposal2]);
    const phase = state.value.phase, liveRoot = io.maybe(root2), quarantined = io.maybe(payload2);
    const rootExpected = saved.value.entries.at(-1);
    if (phase === "prepared" || phase === "root-issued") {
      if (Boolean(liveRoot) === Boolean(quarantined) || phase === "prepared" && !liveRoot)
        throw Error("LINUX_UNINSTALL_ROOT_BOUNDARY");
      checkItem(liveRoot ? root2 : payload2, rootExpected, false);
    } else if (liveRoot && !(completedOnly && location !== removal))
      throw Error("LINUX_UNINSTALL_FOREIGN_ROOT");
    else if (phase === "root-retained" || phase === "maintenance-issued") {
      if (!quarantined) throw Error("LINUX_UNINSTALL_MISSING_PAYLOAD");
      checkItem(payload2, rootExpected, false);
    }
    const old = completedOnly && location !== removal ? null : io.maybe(work), kept = io.maybe(savedMaintenance2);
    if (phase === "prepared" || phase === "root-issued" || phase === "root-retained" || phase === "maintenance-issued") {
      if (Boolean(old) === Boolean(kept) || phase !== "maintenance-issued" && !old)
        throw Error("LINUX_UNINSTALL_MAINTENANCE_BOUNDARY");
    } else if (old || !kept) throw Error("LINUX_UNINSTALL_FOREIGN_MAINTENANCE");
    const original = originalJournal(saved.value.initial), journalPath = (old ? work : savedMaintenance2) + "/" + original.name;
    checkItem(old ? work : savedMaintenance2, saved.value.maintenance, false);
    if (io.names(old ? work : savedMaintenance2, 2).join() !== original.name || io.read(journalPath, 8192).toString("base64") !== original.original.base64)
      throw Error("LINUX_UNINSTALL_ORIGINAL_JOURNAL_CHANGED");
    confirmedReadback(saved.value, old ? work : savedMaintenance2);
    if (phase === "deleting") remaining(saved.value, state.value, hashes);
    if (phase === "complete" && (quarantined || io.names(disposal2, 1).length))
      throw Error("LINUX_UNINSTALL_INCOMPLETE");
    return {
      kind: "resume",
      snapshot: saved.value,
      progress: state.value,
      rawState: state.raw
    };
  };
  const inspect = async (hashes = true) => {
    if (!io.available()) throw Error("LINUX_UNINSTALL_NATIVE_CAPABILITY_REQUIRED");
    if (!io.maybe(removal)) return { kind: "fresh", snapshot: await makeSnapshot() };
    return stored(hashes);
  };
  const reviewHash = (value) => hash3(JSON.stringify(value));
  let completion, archive = null;
  const completed = () => {
    const current = stored(true, true, archive ?? removal);
    if (completion && reviewHash(current) !== reviewHash(completion))
      throw Error("LINUX_UNINSTALL_COMPLETION_CHANGED");
    completion = current;
    return clone2(current);
  };
  return Object.freeze({
    completed,
    archiveCompleted() {
      if (configuration.action !== "install" || !completion || archive)
        throw Error("LINUX_UNINSTALL_ARCHIVE_UNPREPARED");
      io.reserved();
      completed();
      const target = work + "-removed-" + completion.snapshot.initial.root.installationId;
      if (io.maybe(target)) throw Error("LINUX_UNINSTALL_ARCHIVE_EXISTS");
      const expected = entry("", io.stat(removal), "directory");
      io.move(removal, target, expected);
      archive = target;
      completed();
      return target;
    },
    inspect: () => adopt("inspect", () => inspect()),
    reviewHash,
    describe(review) {
      return "Diagnostic Hub Linux setup\nOperation: uninstall-current\nApplication: " + root2 + "\nInstalled version: " + review.snapshot.initial.root.manifest.version + "\nSettings/reports retained: " + review.snapshot.initial.root.profile + "\nOnly this current no-menu payload is removed. " + (review.snapshot.confirmedCleanup ? "Its predecessor cleanup is complete and published. The external cleanup ledger and original transaction records are retained. " : "Original transaction records are retained, including any completed initial Finalize journal. ") + "Prior recovery payloads are not removed.";
    },
    async run(review, consent) {
      if (configuration.action !== "uninstall-current")
        throw Error("LINUX_UNINSTALL_SELECTION");
      if (used) throw Error("LINUX_UNINSTALL_CONSUMED");
      used = true;
      if (consent !== true) throw Error("LINUX_UNINSTALL_CONSENT");
      let complete = false;
      try {
        lease = await adopt(
          "reserve",
          () => io.kernel.acquire({
            root: root2,
            uid: configuration.host.uid,
            key: "dh-linux-" + hash3(configuration.host.uid + "\0" + root2),
            owner: configuration.owner
          })
        );
        if (!lease) return { status: "refused", owner: owner2 };
        await io.kernel.current(lease.handle);
        let actual = await inspect();
        if (reviewHash(actual) !== reviewHash(review))
          throw Error("LINUX_UNINSTALL_REVIEW_CHANGED");
        const snapshot = actual.snapshot;
        let progress, rawState;
        if (actual.kind === "fresh") {
          io.mkdir(removal);
          io.mkdir(disposal);
          const raw = Buffer.from(JSON.stringify(snapshot));
          if (raw.length > SNAPSHOT_CAP) throw Error("LINUX_UNINSTALL_SNAPSHOT_BOUND");
          io.write(snapshotFile, raw, true);
          progress = {
            schemaVersion: 1,
            snapshotSHA256: hash3(raw),
            phase: "prepared",
            index: 0,
            leaf: "source"
          };
          rawState = Buffer.from(JSON.stringify(progress));
          io.write(progressFile, rawState, true);
        } else {
          progress = actual.progress;
          rawState = actual.rawState;
        }
        const save = (next) => {
          const bytes = Buffer.from(JSON.stringify(next));
          io.write(progressFile, bytes, false, rawState);
          progress = next;
          rawState = bytes;
        };
        const guard = async () => {
          await io.kernel.current(lease.handle);
          await inspect(false);
        };
        if (progress.phase === "prepared" || progress.phase === "root-issued") {
          await guard();
          if (io.maybe(root2)) {
            save({ ...progress, phase: "root-issued" });
            await guard();
            io.move(root2, payload, snapshot.entries.at(-1));
          }
          save({ ...progress, phase: "root-retained" });
        }
        if (progress.phase === "root-retained" || progress.phase === "maintenance-issued") {
          await guard();
          if (io.maybe(work)) {
            save({ ...progress, phase: "maintenance-issued" });
            await guard();
            io.move(work, savedMaintenance, snapshot.maintenance);
          }
          save({ ...progress, phase: "deleting" });
        }
        while (progress.phase === "deleting" && progress.index < snapshot.entries.length) {
          await guard();
          const item = snapshot.entries[progress.index], from = payload + (item.path ? "/" + item.path : "");
          if (io.maybe(from)) {
            checkItem(from, item);
            if (item.kind === "directory" && io.names(from, 1).length)
              throw Error("LINUX_UNINSTALL_DIRECTORY_NOT_EMPTY");
            save({ ...progress, leaf: "move-issued" });
            await guard();
            io.move(from, disposal + "/entry", item);
            save({ ...progress, leaf: "staged" });
          }
          if (io.maybe(disposal + "/entry")) {
            checkItem(disposal + "/entry", item);
            if (item.kind === "directory" && io.names(disposal + "/entry", 1).length)
              throw Error("LINUX_UNINSTALL_DIRECTORY_NOT_EMPTY");
            save({ ...progress, leaf: "unlink-issued" });
            await guard();
            await adopt("unlink-issued", () => io.remove(disposal + "/entry", item));
          } else if (progress.leaf !== "unlink-issued")
            throw Error("LINUX_UNINSTALL_UNISSUED_ABSENCE");
          save({ ...progress, index: progress.index + 1, leaf: "source" });
        }
        if (progress.phase === "deleting") save({ ...progress, phase: "complete" });
        complete = progress.phase === "complete";
        await guard();
        if (await io.kernel.release(lease.handle, lease.identity) !== true)
          throw Error("LINUX_UNINSTALL_RELEASE_UNKNOWN");
        lease = null;
        io.healthy();
        return {
          status: "current-payload-removed",
          owner: owner2,
          profileRetained: true,
          originalRecordsRetained: true,
          priorRecoveryPayloadsRemoved: false,
          finalizationAuthority: false
        };
      } catch (error) {
        if (!primarySet) {
          primarySet = true;
          primary = error;
        }
        if (complete && io.knownRelease()) {
          lease = null;
          return { status: "refused", owner: owner2 };
        }
        return { status: "retained-unknown", owner: owner2 };
      }
    },
    diagnostics: () => Object.freeze({
      primarySet,
      pending,
      reservation: lease ? "held" : "none",
      backend: io.diagnostics()
    })
  });
}

// ../hub/electron/linux-retained-cleanup.ts
var import_node_path5 = __toESM(require("node:path"));
var import_node_crypto5 = require("node:crypto");
var import_node_util2 = require("node:util");
var clone3 = (value) => JSON.parse(JSON.stringify(value));
var hash4 = (value) => (0, import_node_crypto5.createHash)("sha256").update(value).digest("hex");
var metadata2 = [INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER];
var CAP = MAX_INSTALLATION_MANIFEST_BYTES * 6 + 131072;
var MAX_ENTRIES = 20010;
var compare2 = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var retained2 = /* @__PURE__ */ new Set();
var owners2 = /* @__PURE__ */ new WeakMap();
var genuinePromise = import_node_util2.types.isPromise;
var intrinsicThen = Promise.prototype.then;
var intrinsicApply = Reflect.apply;
var interruptionSelections = /* @__PURE__ */ new WeakMap();
var interruptions = /* @__PURE__ */ new WeakMap();
function fields4(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some((key) => !keys.includes(key)))
    throw Error("LINUX_FINALIZE_CLEANUP_GRAMMAR");
}
function identity2(info, item) {
  return !info.isSymbolicLink() && info.dev === item.dev && info.ino === item.ino && info.uid === item.uid && info.mode === item.mode && (item.kind === "file" ? info.isFile() && info.nlink === 1 && info.size === item.bytes : info.isDirectory() && info.nlink > 0);
}
function entry2(name2, info, kind, sha256) {
  if (info.isSymbolicLink() || !Number.isSafeInteger(info.dev) || info.dev < 0 || !Number.isSafeInteger(info.ino) || info.ino < 1 || !Number.isInteger(info.uid) || info.uid < 1 || (info.mode & 3602) !== 0 || kind === "file" && (!info.isFile() || info.nlink !== 1) || kind === "directory" && (!info.isDirectory() || info.nlink < 1))
    throw Error("LINUX_FINALIZE_CLEANUP_ENTRY");
  return {
    path: name2,
    kind,
    dev: info.dev,
    ino: info.ino,
    uid: info.uid,
    mode: info.mode,
    ...kind === "file" ? { bytes: info.size, sha256 } : {}
  };
}
function initial2(view, configuration) {
  checkedLinuxModelView(view, configuration);
  assertLinuxRetainedFinalizePreimages(view, configuration);
  const current = view.root, previous = view.previous, journal = view.journal, completed = view.history?.completed;
  if (configuration.action !== "finalize" || configuration.menu || current?.menu || previous?.menu || !current || !previous || !journal || !completed || !view.history?.journalOriginal || view.history.lineage?.length || view.stage || Object.values(view.activity).some((state) => state !== "inactive") || journal.phase !== "candidate-active" || journal.transactionId !== configuration.transactionId || journal.transactionId !== current.transactionId || journal.installationId !== current.installationId || journal.installationId !== previous.installationId || journal.candidateSHA256 !== current.verifiedManifestSHA256 || journal.previousSHA256 !== previous.verifiedManifestSHA256 || !view.history.cleanup && (completed.journal.previousSHA256 !== null || completed.journal.phase !== "candidate-active") || completed.journal.transactionId !== previous.transactionId || completed.journal.candidateSHA256 !== previous.verifiedManifestSHA256 || current.profile !== previous.profile || current.profile !== journal.profile || current.identity.dev === previous.identity.dev && current.identity.ino === previous.identity.ino)
    throw Error("LINUX_FINALIZE_CLEANUP_FIRST_UPDATE_REQUIRED");
}
function checkedLinuxRetainedSealIntent(input, snapshot, snapshotSHA256) {
  fields4(input, [
    "schemaVersion",
    "root",
    "installationId",
    "transactionId",
    "uid",
    "snapshotSHA256",
    "original",
    "staged"
  ]);
  const configuration = snapshot.configuration, original = snapshot.initial.history.journalOriginal, confirmed = Buffer.from(
    JSON.stringify({ ...snapshot.initial.journal, phase: "candidate-confirmed" })
  );
  if (input.schemaVersion !== 1 || input.root !== configuration.root || input.installationId !== configuration.installationId || input.transactionId !== configuration.transactionId || input.uid !== configuration.host.uid || input.snapshotSHA256 !== snapshotSHA256)
    throw Error("LINUX_FINALIZE_SEAL_BINDING");
  for (const [item, name2, bytes, digest3] of [
    [
      input.original,
      "journal.json",
      Buffer.from(original.base64, "base64").length,
      original.sha256
    ],
    [input.staged, "confirmed-journal.json", confirmed.length, hash4(confirmed)]
  ]) {
    fields4(item, ["path", "kind", "dev", "ino", "uid", "mode", "bytes", "sha256"]);
    if (item.path !== name2 || item.kind !== "file" || item.uid !== input.uid || !Number.isSafeInteger(item.dev) || item.dev < 0 || !Number.isSafeInteger(item.ino) || item.ino < 1 || !Number.isSafeInteger(item.mode) || item.mode < 0 || item.mode > 65535 || (item.mode & 61440) !== 32768 || (item.mode & 3647) !== 0 || name2 === "confirmed-journal.json" && item.mode !== 33152 || item.bytes !== bytes || item.sha256 !== digest3)
      throw Error("LINUX_FINALIZE_SEAL_IDENTITY");
  }
  if (input.original.dev !== input.staged.dev || input.original.ino === input.staged.ino)
    throw Error("LINUX_FINALIZE_SEAL_ALIAS");
  return clone3(input);
}
function createLinuxSealInterruptionSelection() {
  const selection = Object.freeze({});
  interruptionSelections.set(selection, { phase: "selected", primarySet: false });
  return selection;
}
function isLinuxSealInterruption(value) {
  return Boolean(value && typeof value === "object" && interruptions.has(value));
}
var copyInterruptionObservation = (value) => ({
  ...clone3(value),
  cleanup: {
    ...clone3(value.cleanup),
    rawSnapshot: value.cleanup.rawSnapshot ? Buffer.from(value.cleanup.rawSnapshot) : null,
    rawState: value.cleanup.rawState ? Buffer.from(value.cleanup.rawState) : null
  }
});
function bindLinuxSealInterruption(selection, input, readActual) {
  const state = selection && typeof selection === "object" ? interruptionSelections.get(selection) : void 0;
  if (!state || state.phase !== "selected") throw Error("LINUX_SEAL_INTERRUPTION_SELECTION");
  state.phase = "binding";
  const failed = (error) => {
    if (!state.primarySet) {
      state.primarySet = true;
      state.primary = error;
    }
    state.phase = "retained-unknown";
    throw error;
  };
  let plan;
  try {
    plan = checkedLinuxModelPlan(input);
    initial2(plan.review, plan);
    if (typeof readActual !== "function") throw Error("LINUX_SEAL_INTERRUPTION_READER");
  } catch (error) {
    return failed(error);
  }
  const backend = Object.freeze({}), reviewSHA256 = linuxModelReviewSHA256(plan.review);
  state.phase = "bound";
  return Object.freeze({
    pause() {
      if (state.phase !== "bound") throw Error("LINUX_SEAL_INTERRUPTION_CONSUMED");
      state.phase = "observing";
      try {
        const observed2 = readActual();
        state.lastReturned = observed2;
        if (genuinePromise(observed2)) {
          const refusal2 = Error("LINUX_SEAL_INTERRUPTION_ASYNC_READER"), task = {
            joinSet: false,
            settled: "pending",
            outcomeSet: false,
            intrinsicFailureSet: false
          };
          state.unsupportedPromise = task;
          state.primarySet = true;
          state.primary = refusal2;
          state.phase = "retained-unknown";
          try {
            task.join = intrinsicApply(intrinsicThen, observed2, [
              (value) => {
                task.outcome = value;
                task.outcomeSet = true;
                task.settled = "resolved";
              },
              (error) => {
                task.outcome = error;
                task.outcomeSet = true;
                task.settled = "rejected";
              }
            ]);
            task.joinSet = true;
          } catch (error) {
            task.intrinsicFailureSet = true;
            task.intrinsicFailure = error;
          }
          throw refusal2;
        }
        if (observed2 && (typeof observed2 === "object" || typeof observed2 === "function") && Object.getOwnPropertyDescriptor(observed2, "then"))
          throw Error("LINUX_SEAL_INTERRUPTION_THENABLE_READER");
        fields4(observed2, [
          "view",
          "cleanup",
          "staged",
          "fileDescriptors",
          "directories",
          "pending"
        ]);
        const cleanup = observed2.cleanup, snapshot = cleanup.snapshot, snapshotRaw = cleanup.rawSnapshot, intent = cleanup.seal?.intent;
        if (observed2.fileDescriptors !== 0 || observed2.directories !== 0 || observed2.pending !== null || cleanup.kind !== "resume" || !snapshotRaw || !cleanup.rawState || cleanup.progress?.phase !== "complete" || cleanup.progress.index !== snapshot.entries.length || cleanup.progress.leaf !== "source" || cleanup.seal?.state !== "preparing" || !intent || !Buffer.from(JSON.stringify(snapshot)).equals(snapshotRaw) || !Buffer.from(JSON.stringify(cleanup.progress)).equals(cleanup.rawState) || cleanup.progress.snapshotSHA256 !== hash4(snapshotRaw) || snapshot.configuration.root !== plan.root || snapshot.configuration.transactionId !== plan.transactionId || snapshot.configuration.installationId !== plan.installationId || snapshot.configuration.host.uid !== plan.host.uid || linuxModelReviewSHA256(snapshot.initial) !== reviewSHA256 || hash4(JSON.stringify(intent)) !== cleanup.seal.intentSHA256)
          throw Error("LINUX_SEAL_INTERRUPTION_CHECKPOINT");
        checkedLinuxRetainedSealIntent(intent, snapshot, hash4(snapshotRaw));
        fields4(observed2.staged, [
          "path",
          "kind",
          "dev",
          "ino",
          "uid",
          "mode",
          "bytes",
          "sha256"
        ]);
        const wantedStage = { ...intent.staged, bytes: 0, sha256: hash4(Buffer.alloc(0)) };
        if (Object.entries(wantedStage).some(
          ([key, value]) => observed2.staged[key] !== value
        ))
          throw Error("LINUX_SEAL_INTERRUPTION_STAGE");
        const view = observed2.view, normalized = {
          ...clone3(view),
          activity: {
            root: "inactive",
            stage: "inactive",
            previous: "inactive"
          }
        };
        checkedLinuxModelView(normalized, plan);
        if (view.activity.root !== "active" || view.activity.stage !== "inactive" || view.activity.previous !== "inactive" || view.stage || view.previous || JSON.stringify(view.root) !== JSON.stringify(snapshot.initial.root) || JSON.stringify(view.source) !== JSON.stringify(plan.review.source) || JSON.stringify(view.journal) !== JSON.stringify(snapshot.initial.journal) || view.history?.cleanup?.snapshotSHA256 !== hash4(snapshotRaw) || view.history.cleanup.progress.phase !== "complete" || view.history.cleanup.seal?.state !== "preparing" || view.history.cleanup.seal.intentSHA256 !== cleanup.seal.intentSHA256)
          throw Error("LINUX_SEAL_INTERRUPTION_VIEW");
        const result = Object.freeze({}), observation = {
          view: clone3(view),
          cleanup,
          staged: clone3(observed2.staged),
          kind: "cooperative-seal-preparing-pause",
          nativeQualified: false,
          releaseAcceptance: false,
          abruptInterruptionObserved: false
        };
        interruptions.set(result, {
          backend,
          selection,
          observation: copyInterruptionObservation(observation)
        });
        state.phase = "paused";
        return result;
      } catch (error) {
        return failed(error);
      }
    },
    observation(value) {
      const record2 = value && typeof value === "object" ? interruptions.get(value) : void 0;
      if (!record2 || record2.backend !== backend || record2.selection !== selection || state.phase !== "paused")
        throw Error("LINUX_SEAL_INTERRUPTION_OWNER");
      return copyInterruptionObservation(record2.observation);
    },
    diagnostics: () => Object.freeze({
      phase: state.phase,
      primarySet: state.primarySet,
      readerPromise: state.unsupportedPromise ? Object.freeze({
        joinSet: state.unsupportedPromise.joinSet,
        settled: state.unsupportedPromise.settled,
        outcomeSet: state.unsupportedPromise.outcomeSet,
        intrinsicFailureSet: state.unsupportedPromise.intrinsicFailureSet
      }) : null
    })
  });
}
function createLinuxRetainedCleanup(io) {
  const configuration = checkedLinuxModelConfiguration(clone3(io.configuration())), root2 = configuration.root, work = import_node_path5.default.posix.join(
    import_node_path5.default.posix.dirname(root2),
    ".DiagnosticHub-maintenance-" + hash4(root2).slice(0, 20)
  ), previous = work + "/previous-" + configuration.transactionId, ledger = work + "-finalize-" + configuration.transactionId, payload = ledger + "/payload", disposal = ledger + "/disposal", snapshotFile = ledger + "/snapshot.json", stateFile = ledger + "/state.json";
  let used = false, primarySet = false, primary, pending = null, lastReturn;
  const owner2 = Object.freeze({});
  owners2.set(owner2, { state: () => ({ io, primarySet, primary, pending, lastReturn }) });
  retained2.add(owner2);
  const adopt = async (name2, operation) => {
    pending = name2;
    try {
      const value = await operation();
      lastReturn = value;
      pending = null;
      return value;
    } catch (error) {
      if (!primarySet) {
        primarySet = true;
        primary = error;
      }
      throw error;
    }
  };
  const names = (directory, limit2) => {
    const result = io.names(directory, limit2);
    if (!Array.isArray(result) || result.length > limit2 || new Set(result).size !== result.length || result.some(
      (name2) => typeof name2 !== "string" || !name2 || name2 === "." || name2 === ".." || /[\\/\x00-\x1f\x7f]/.test(name2)
    ))
      throw Error("LINUX_FINALIZE_CLEANUP_NAMES");
    return result;
  };
  const check = (file, item, bytes = true) => {
    const stat = io.stat(file);
    if (!identity2(stat, item) || stat.uid !== configuration.host.uid || bytes && item.kind === "file" && io.hash(file, item.bytes) !== item.sha256)
      throw Error("LINUX_FINALIZE_CLEANUP_CHANGED");
  };
  const privateDirectory = (file) => {
    const info = io.stat(file);
    entry2("", info, "directory");
    if (info.uid !== configuration.host.uid || (info.mode & 4095) !== 448)
      throw Error("LINUX_FINALIZE_CLEANUP_PRIVATE_DIRECTORY");
  };
  const parse = (file, cap) => {
    const info = io.stat(file);
    entry2("", info, "file", "");
    if (info.uid !== configuration.host.uid || info.size > cap)
      throw Error("LINUX_FINALIZE_CLEANUP_PRIVATE_FILE");
    const raw = io.read(file, cap, true), value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    if (!Buffer.from(JSON.stringify(value)).equals(raw) || !identity2(io.stat(file), entry2("", info, "file", "")))
      throw Error("LINUX_FINALIZE_CLEANUP_PARTIAL_STATE");
    return { value, raw };
  };
  const snapshotCheck = (snapshot) => {
    fields4(snapshot, [
      "schemaVersion",
      "configuration",
      "initial",
      "entries",
      "originals",
      ...Object.hasOwn(snapshot, "parent") ? ["parent"] : []
    ]);
    const historical = checkedLinuxModelConfiguration(snapshot.configuration);
    if (snapshot.schemaVersion !== 1 || historical.root !== root2 || historical.transactionId !== configuration.transactionId || historical.installationId !== configuration.installationId || historical.host.uid !== configuration.host.uid || historical.host.home !== configuration.host.home || historical.host.appData !== configuration.host.appData || !Array.isArray(snapshot.entries) || !snapshot.entries.length || snapshot.entries.length > MAX_ENTRIES || !Array.isArray(snapshot.originals) || snapshot.originals.length !== metadata2.length)
      throw Error("LINUX_FINALIZE_CLEANUP_SNAPSHOT");
    initial2(snapshot.initial, historical);
    if (Boolean(snapshot.initial.history?.cleanup) !== Object.hasOwn(snapshot, "parent"))
      throw Error("LINUX_FINALIZE_CLEANUP_PARENT_REQUIRED");
    const originals = /* @__PURE__ */ new Map();
    for (const original of snapshot.originals) {
      fields4(original, ["path", "base64", "sha256"]);
      if (typeof original.base64 !== "string") throw Error("LINUX_FINALIZE_CLEANUP_ORIGINAL");
      const raw = Buffer.from(original.base64, "base64");
      if (!metadata2.includes(original.path) || originals.has(original.path) || !raw.length || raw.toString("base64") !== original.base64 || hash4(raw) !== original.sha256)
        throw Error("LINUX_FINALIZE_CLEANUP_ORIGINAL");
      originals.set(original.path, raw);
    }
    const decode = (name2) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(originals.get(name2))), manifest2 = validateInstallationManifest(decode(INSTALLATION_MANIFEST)), record2 = validateInstallationRecord(decode(INSTALLATION_RECORD)), owned = decode(SETUP_OWNER), old = snapshot.initial.previous;
    fields4(owned, [
      "schemaVersion",
      "product",
      "root",
      "installationId",
      "transactionId",
      "options",
      "integrations"
    ]);
    fields4(owned.options, ["startMenu", "desktop", "launch"]);
    if (JSON.stringify(manifest2) !== JSON.stringify(old.manifest) || hash4(originals.get(INSTALLATION_MANIFEST)) !== old.verifiedManifestSHA256 || record2.manifestSHA256 !== old.verifiedManifestSHA256 || record2.installationId !== old.installationId || record2.profile !== "dedicated" || owned.schemaVersion !== 1 || owned.product !== INSTALLATION_PRODUCT || owned.root !== root2 || owned.installationId !== old.installationId || owned.transactionId !== old.transactionId || !Array.isArray(owned.integrations) || owned.integrations.length || Object.values(owned.options).some((value) => value !== false))
      throw Error("LINUX_FINALIZE_CLEANUP_ORIGINAL_BINDING");
    const required = new Map(manifest2.files.map((file) => [file.path, file])), dirs = /* @__PURE__ */ new Set([""]), seen = /* @__PURE__ */ new Set();
    for (const name2 of [...required.keys(), ...metadata2]) {
      let parent = import_node_path5.default.posix.dirname(name2);
      while (parent !== ".") {
        dirs.add(parent);
        parent = import_node_path5.default.posix.dirname(parent);
      }
    }
    for (const item of snapshot.entries) {
      fields4(item, [
        "path",
        "kind",
        "dev",
        "ino",
        "uid",
        "mode",
        ...item.kind === "file" ? ["bytes", "sha256"] : []
      ]);
      if (typeof item.path !== "string" || seen.has(item.path) || item.uid !== configuration.host.uid || !Number.isSafeInteger(item.dev) || item.dev < 0 || !Number.isSafeInteger(item.ino) || item.ino < 1 || !Number.isInteger(item.mode) || (item.mode & 3602) !== 0)
        throw Error("LINUX_FINALIZE_CLEANUP_SNAPSHOT_ENTRY");
      seen.add(item.path);
      if (item.kind === "directory") {
        if (!dirs.delete(item.path)) throw Error("LINUX_FINALIZE_CLEANUP_DIRECTORY_PLAN");
      } else if (item.kind === "file") {
        const known = required.get(item.path), original = originals.get(item.path);
        if (known ? known.kind !== "file" || known.bytes !== item.bytes || known.sha256 !== item.sha256 : !original || original.length !== item.bytes || hash4(original) !== item.sha256)
          throw Error("LINUX_FINALIZE_CLEANUP_FILE_PLAN");
        required.delete(item.path);
      } else throw Error("LINUX_FINALIZE_CLEANUP_ENTRY_KIND");
    }
    if (dirs.size || required.size || !metadata2.every((name2) => seen.has(name2)))
      throw Error("LINUX_FINALIZE_CLEANUP_INCOMPLETE_PLAN");
    const ordered2 = [...snapshot.entries].sort(
      (a, b) => a.kind !== b.kind ? a.kind === "file" ? -1 : 1 : a.kind === "file" ? compare2(a.path, b.path) : b.path.split("/").length - a.path.split("/").length || compare2(b.path, a.path)
    );
    const rootEntry = snapshot.entries.find((item) => item.path === "");
    if (JSON.stringify([...ordered2.filter((item) => item.path !== ""), rootEntry]) !== JSON.stringify(snapshot.entries) || rootEntry.dev !== old.identity.dev || rootEntry.ino !== old.identity.ino || rootEntry.uid !== old.identity.uid)
      throw Error("LINUX_FINALIZE_CLEANUP_ORDER");
    if (snapshot.parent) parentShape(snapshot);
  };
  const parentFiles = [
    "original-completed-journal.json",
    "original-journal.json",
    "seal-intent.json",
    "snapshot.json",
    "state.json",
    "unconfirmed-journal.json"
  ];
  const sameRecorded = (a, b) => ["kind", "dev", "ino", "uid", "mode", "bytes", "sha256"].every(
    (key) => a[key] === b[key]
  );
  const parentShape = (snapshot) => {
    const saved = snapshot.parent, parent = snapshot.initial.history.cleanup, original = snapshot.initial.history.completed;
    fields4(saved, ["entries", "anchor"]);
    if (!Array.isArray(saved.entries) || saved.entries.length !== parentFiles.length + 2)
      throw Error("LINUX_FINALIZE_PARENT_INVENTORY");
    const paths = [...parentFiles, "disposal", ""], identities = /* @__PURE__ */ new Set();
    for (const [index, item] of saved.entries.entries()) {
      const file = index < parentFiles.length;
      fields4(item, [
        "path",
        "kind",
        "dev",
        "ino",
        "uid",
        "mode",
        ...file ? ["bytes", "sha256"] : []
      ]);
      const key = item.dev + ":" + item.ino;
      if (item.path !== paths[index] || item.kind !== (file ? "file" : "directory") || !Number.isSafeInteger(item.dev) || item.dev < 0 || !Number.isSafeInteger(item.ino) || item.ino <= 0 || identities.has(key) || item.uid !== configuration.host.uid || item.mode !== (file ? 33152 : 16832) || file && (!Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > (item.path === "snapshot.json" ? CAP : 8192) || typeof item.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.sha256)))
        throw Error("LINUX_FINALIZE_PARENT_ENTRY");
      identities.add(key);
    }
    const expected = /* @__PURE__ */ new Map([
      ["snapshot.json", parent.snapshotSHA256],
      ["seal-intent.json", parent.seal.intentSHA256],
      ["original-journal.json", parent.initial.history.journalOriginal.sha256],
      ["unconfirmed-journal.json", parent.initial.history.journalOriginal.sha256],
      ["original-completed-journal.json", parent.initial.history.completed.sha256]
    ]);
    for (const item of saved.entries)
      if (expected.has(item.path) && item.sha256 !== expected.get(item.path))
        throw Error("LINUX_FINALIZE_PARENT_ORIGINAL");
    const anchor = saved.anchor;
    fields4(anchor, ["path", "kind", "dev", "ino", "uid", "mode", "bytes", "sha256"]);
    if (anchor.path !== "completed-journal.json" || anchor.kind !== "file" || anchor.mode !== 33152 || anchor.uid !== configuration.host.uid || !Number.isSafeInteger(anchor.dev) || anchor.dev < 0 || !Number.isSafeInteger(anchor.ino) || anchor.ino <= 0 || identities.has(anchor.dev + ":" + anchor.ino) || !Number.isSafeInteger(anchor.bytes) || anchor.bytes < 1 || anchor.bytes > 8192 || anchor.bytes !== Buffer.from(original.base64, "base64").length || anchor.sha256 !== original.sha256)
      throw Error("LINUX_FINALIZE_PARENT_ANCHOR");
  };
  const parentReadback = (snapshot, progress, ownSeal) => {
    if (!snapshot.parent) return;
    parentShape(snapshot);
    const saved = snapshot.parent, parent = snapshot.initial.history.cleanup, parentLedger = work + "-finalize-" + parent.configuration.transactionId, allowed = [...parentFiles, "disposal"].sort();
    if (JSON.stringify(names(parentLedger, allowed.length + 1).sort()) !== JSON.stringify(allowed) || names(parentLedger + "/disposal", 1).length)
      throw Error("LINUX_FINALIZE_PARENT_FOREIGN_STATE");
    for (const item of saved.entries)
      check(parentLedger + (item.path ? "/" + item.path : ""), item);
    const readParent = (name2, cap = 8192) => {
      const item = saved.entries.find((entry3) => entry3.path === name2), raw = io.read(parentLedger + "/" + name2, cap, true);
      if (raw.length !== item.bytes || hash4(raw) !== item.sha256)
        throw Error("LINUX_FINALIZE_PARENT_ORIGINAL_CHANGED");
      check(parentLedger + "/" + name2, item);
      return raw;
    };
    const decode = (raw) => {
      const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
      if (!Buffer.from(JSON.stringify(value)).equals(raw))
        throw Error("LINUX_FINALIZE_PARENT_PARTIAL_STATE");
      return value;
    };
    const parentSnapshot = decode(
      readParent("snapshot.json", CAP)
    ), parentState = decode(readParent("state.json")), intentRaw = readParent("seal-intent.json");
    fields4(parentSnapshot, [
      "schemaVersion",
      "configuration",
      "initial",
      "entries",
      "originals"
    ]);
    if (parentSnapshot.schemaVersion !== 1 || JSON.stringify(parentSnapshot.configuration) !== JSON.stringify(parent.configuration) || linuxModelReviewSHA256(parentSnapshot.initial) !== linuxModelReviewSHA256(parent.initial) || !Array.isArray(parentSnapshot.entries) || parentSnapshot.entries.length !== parent.entries)
      throw Error("LINUX_FINALIZE_PARENT_SNAPSHOT_CHANGED");
    initial2(
      parentSnapshot.initial,
      checkedLinuxModelConfiguration(parentSnapshot.configuration)
    );
    if (parentSnapshot.initial.history?.cleanup) throw Error("LINUX_FINALIZE_PARENT_DEPTH");
    fields4(parentState, ["schemaVersion", "snapshotSHA256", "phase", "index", "leaf"]);
    if (parentState.schemaVersion !== 1 || parentState.snapshotSHA256 !== parent.snapshotSHA256 || parentState.phase !== "complete" || parentState.index !== parent.entries || parentState.leaf !== "source")
      throw Error("LINUX_FINALIZE_PARENT_INCOMPLETE");
    const intent = checkedLinuxRetainedSealIntent(
      decode(intentRaw),
      parentSnapshot,
      parent.snapshotSHA256
    ), retired = saved.entries.find((item) => item.path === "unconfirmed-journal.json");
    if (!sameRecorded(intent.original, retired) || !sameRecorded(intent.staged, saved.anchor))
      throw Error("LINUX_FINALIZE_PARENT_INTENT_ANCHOR");
    const before = parent.initial.history;
    if (readParent("original-journal.json").toString("base64") !== before.journalOriginal.base64 || readParent("unconfirmed-journal.json").toString("base64") !== before.journalOriginal.base64 || readParent("original-completed-journal.json").toString("base64") !== before.completed.base64)
      throw Error("LINUX_FINALIZE_PARENT_HISTORY_CHANGED");
    const liveAnchor = work + "/completed-journal.json", savedAnchor = ledger + "/original-completed-journal.json", live = io.maybe(liveAnchor), kept = io.maybe(savedAnchor);
    if (!live && !kept || kept && progress?.phase !== "complete")
      throw Error("LINUX_FINALIZE_PARENT_ANCHOR_BOUNDARY");
    if (live && kept) {
      if (ownSeal?.state !== "published")
        throw Error("LINUX_FINALIZE_PARENT_ANCHOR_BOUNDARY");
      check(liveAnchor, ownSeal.intent.staged);
    }
    const anchorPath = kept ? savedAnchor : liveAnchor;
    check(anchorPath, saved.anchor);
    if (io.read(anchorPath, 8192, true).toString("base64") !== snapshot.initial.history.completed.base64)
      throw Error("LINUX_FINALIZE_PARENT_ANCHOR_CHANGED");
    check(anchorPath, saved.anchor);
    check(parentLedger, saved.entries.at(-1));
    check(parentLedger + "/disposal", saved.entries.at(-2));
    if (JSON.stringify(names(parentLedger, allowed.length + 1).sort()) !== JSON.stringify(allowed) || names(parentLedger + "/disposal", 1).length)
      throw Error("LINUX_FINALIZE_PARENT_FOREIGN_STATE");
  };
  const captureParent = (view) => {
    const parent = view.history.cleanup, parentLedger = work + "-finalize-" + parent.configuration.transactionId, entries = parentFiles.map((name2) => {
      const file2 = parentLedger + "/" + name2, info2 = io.stat(file2);
      entry2(name2, info2, "file", "");
      if (!Number.isSafeInteger(info2.size) || info2.size < 1 || info2.size > (name2 === "snapshot.json" ? CAP : 8192))
        throw Error("LINUX_FINALIZE_PARENT_FILE_BOUND");
      return entry2(name2, info2, "file", io.hash(file2, info2.size));
    });
    entries.push(entry2("disposal", io.stat(parentLedger + "/disposal"), "directory"));
    entries.push(entry2("", io.stat(parentLedger), "directory"));
    const file = work + "/completed-journal.json", info = io.stat(file);
    entry2("completed-journal.json", info, "file", "");
    if (!Number.isSafeInteger(info.size) || info.size < 1 || info.size > 8192)
      throw Error("LINUX_FINALIZE_PARENT_FILE_BOUND");
    return {
      entries,
      anchor: entry2("completed-journal.json", info, "file", io.hash(file, info.size))
    };
  };
  const inventory = (base, entries, missing) => {
    const wanted = new Map(entries.map((item) => [item.path, item])), seen = /* @__PURE__ */ new Set();
    if (io.maybe(base)) {
      const visit = (relative) => {
        const file = base + (relative ? "/" + relative : ""), item = wanted.get(relative);
        if (!item) throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_CONTENT");
        check(file, item);
        seen.add(relative);
        if (item.kind === "directory")
          for (const name2 of names(file, MAX_ENTRIES))
            visit(relative ? relative + "/" + name2 : name2);
      };
      visit("");
    }
    for (const item of entries)
      if (!seen.has(item.path) && item !== missing)
        throw Error("LINUX_FINALIZE_CLEANUP_MISSING_ENTRY");
    return seen;
  };
  const progressCheck = (progress, snapshot, raw) => {
    fields4(progress, ["schemaVersion", "snapshotSHA256", "phase", "index", "leaf"]);
    if (progress.schemaVersion !== 1 || progress.snapshotSHA256 !== hash4(raw) || !["prepared", "previous-issued", "previous-retained", "deleting", "complete"].includes(
      progress.phase
    ) || !["source", "move-issued", "staged", "unlink-issued"].includes(progress.leaf) || !Number.isInteger(progress.index) || progress.index < 0 || progress.index > snapshot.entries.length || progress.index === snapshot.entries.length && progress.leaf !== "source" || !["deleting", "complete"].includes(progress.phase) && (progress.index !== 0 || progress.leaf !== "source") || progress.phase === "complete" && (progress.index !== snapshot.entries.length || progress.leaf !== "source"))
      throw Error("LINUX_FINALIZE_CLEANUP_PROGRESS");
  };
  const remaining = (snapshot, progress) => {
    const current = snapshot.entries[progress.index], staged = io.maybe(disposal + "/entry"), from = current ? io.maybe(payload + (current.path ? "/" + current.path : "")) : null;
    if (current && (progress.leaf === "source" ? !from || staged : progress.leaf === "move-issued" ? Boolean(from) === Boolean(staged) : progress.leaf === "staged" ? from || !staged : Boolean(from)))
      throw Error("LINUX_FINALIZE_CLEANUP_LEAF_BOUNDARY");
    if (staged && (!current || progress.leaf === "source"))
      throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_DISPOSAL");
    if (staged) check(disposal + "/entry", current);
    const seen = inventory(
      payload,
      snapshot.entries.slice(progress.index),
      staged || progress.leaf === "unlink-issued" ? current : void 0
    );
    if (staged && seen.has(current.path)) throw Error("LINUX_FINALIZE_CLEANUP_DOUBLE_ENTRY");
    if (names(disposal, 2).some((name2) => name2 !== "entry"))
      throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_DISPOSAL");
  };
  const stored = () => {
    privateDirectory(ledger);
    privateDirectory(disposal);
    if (names(ledger, 10).some(
      (name2) => ![
        "snapshot.json",
        "state.json",
        "payload",
        "disposal",
        "original-journal.json",
        "original-completed-journal.json",
        "seal-intent.json",
        "confirmed-journal.json",
        "unconfirmed-journal.json"
      ].includes(name2)
    ))
      throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_STATE");
    const saved = parse(snapshotFile, CAP), state = parse(stateFile, 8192);
    snapshotCheck(saved.value);
    progressCheck(state.value, saved.value, saved.raw);
    const phase = state.value.phase, from = io.maybe(previous), moved = io.maybe(payload), old = saved.value.entries.at(-1);
    for (const [name2, original] of [
      ["original-journal.json", saved.value.initial.history.journalOriginal],
      ["original-completed-journal.json", saved.value.initial.history.completed]
    ]) {
      const file = ledger + "/" + name2, info = io.maybe(file);
      if (info) {
        entry2("", info, "file", "");
        if (phase !== "complete" || info.uid !== configuration.host.uid || info.size > 8192 || io.read(file, 8192, true).toString("base64") !== original.base64)
          throw Error("LINUX_FINALIZE_CLEANUP_ORIGINAL_JOURNAL_CHANGED");
      }
    }
    if (phase === "prepared" || phase === "previous-issued") {
      if (Boolean(from) === Boolean(moved) || phase === "prepared" && !from)
        throw Error("LINUX_FINALIZE_CLEANUP_PREVIOUS_BOUNDARY");
      inventory(from ? previous : payload, saved.value.entries);
    } else {
      if (from) throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_PREVIOUS");
      if (phase === "previous-retained") {
        if (!moved) throw Error("LINUX_FINALIZE_CLEANUP_MISSING_PAYLOAD");
        check(payload, old, false);
        inventory(payload, saved.value.entries);
      } else if (phase === "deleting") remaining(saved.value, state.value);
      else if (moved || names(disposal, 1).length)
        throw Error("LINUX_FINALIZE_CLEANUP_INCOMPLETE");
    }
    if (phase !== "deleting" && names(disposal, 1).length)
      throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_DISPOSAL");
    let seal;
    const intentFile = ledger + "/seal-intent.json", stageFile = ledger + "/confirmed-journal.json", retiredFile = ledger + "/unconfirmed-journal.json";
    if (io.maybe(intentFile)) {
      if (phase !== "complete") throw Error("LINUX_FINALIZE_SEAL_BEFORE_CLEANUP");
      const raw = parse(intentFile, 8192), intent = checkedLinuxRetainedSealIntent(raw.value, saved.value, hash4(saved.raw)), currentFile = work + "/journal.json", completedFile = work + "/completed-journal.json", current = io.maybe(currentFile), staged = io.maybe(stageFile), retired = io.maybe(retiredFile), confirmed = Buffer.from(
        JSON.stringify({
          ...saved.value.initial.journal,
          phase: "candidate-confirmed"
        })
      );
      const exact = (file, wanted) => {
        const info = io.maybe(file);
        return Boolean(
          info && identity2(info, wanted) && io.hash(file, wanted.bytes) === wanted.sha256 && identity2(io.stat(file), wanted)
        );
      };
      if (staged) {
        if (!Number.isSafeInteger(staged.size) || staged.size < 0 || !identity2(staged, { ...intent.staged, bytes: staged.size }) || staged.size > confirmed.length || !io.read(stageFile, 8192, true).equals(confirmed.subarray(0, staged.size)))
          throw Error("LINUX_FINALIZE_SEAL_STAGE_CHANGED");
        if (current && !retired && exact(currentFile, intent.original))
          seal = {
            intent,
            intentSHA256: hash4(raw.raw),
            state: staged.size === confirmed.length ? "ready" : "preparing"
          };
        else if (!current && retired && exact(retiredFile, intent.original) && exact(stageFile, intent.staged))
          seal = { intent, intentSHA256: hash4(raw.raw), state: "gap" };
      } else if (retired && exact(retiredFile, intent.original) && (exact(currentFile, intent.staged) || exact(completedFile, intent.staged)))
        seal = { intent, intentSHA256: hash4(raw.raw), state: "published" };
      if (!seal) throw Error("LINUX_FINALIZE_SEAL_CONFLICT");
    } else if (io.maybe(stageFile) || io.maybe(retiredFile))
      throw Error("LINUX_FINALIZE_SEAL_INTENT_REQUIRED");
    parentReadback(saved.value, state.value, seal);
    return {
      kind: "resume",
      snapshot: saved.value,
      progress: state.value,
      rawSnapshot: saved.raw,
      rawState: state.raw,
      ...seal ? { seal } : {}
    };
  };
  const inspect = async () => {
    if (io.maybe(ledger)) return stored();
    if (io.maybe(payload) || io.maybe(disposal))
      throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_STATE");
    const view = await io.initial();
    initial2(view, configuration);
    const originals = metadata2.map((name2) => {
      const raw = io.read(previous + "/" + name2, MAX_INSTALLATION_MANIFEST_BYTES, false);
      return { path: name2, base64: raw.toString("base64"), sha256: hash4(raw) };
    });
    const all = [...view.previous.manifest.files.map((file) => file.path), ...metadata2].sort(), dirs = /* @__PURE__ */ new Set([""]);
    for (const file of all) {
      let p = import_node_path5.default.posix.dirname(file);
      while (p !== ".") {
        dirs.add(p);
        p = import_node_path5.default.posix.dirname(p);
      }
    }
    const entries = all.map((name2) => {
      const file = previous + "/" + name2, info = io.stat(file);
      return entry2(name2, info, "file", io.hash(file, info.size));
    });
    for (const directory of [...dirs].filter(Boolean).sort((a, b) => b.split("/").length - a.split("/").length || compare2(b, a)))
      entries.push(entry2(directory, io.stat(previous + "/" + directory), "directory"));
    entries.push(entry2("", io.stat(previous), "directory"));
    const snapshot = {
      schemaVersion: 1,
      configuration: clone3(configuration),
      initial: clone3(view),
      entries,
      originals,
      ...view.history?.cleanup ? { parent: captureParent(view) } : {}
    };
    snapshotCheck(snapshot);
    parentReadback(snapshot, null);
    inventory(previous, entries);
    const fresh2 = await io.initial();
    if (linuxModelReviewSHA256(fresh2) !== linuxModelReviewSHA256(view))
      throw Error("LINUX_FINALIZE_CLEANUP_REVIEW_CHANGED");
    return { kind: "fresh", snapshot, progress: null, rawSnapshot: null, rawState: null };
  };
  const reviewHash = (review) => hash4(
    JSON.stringify({
      ...review,
      rawSnapshot: review.rawSnapshot?.toString("base64") ?? null,
      rawState: review.rawState?.toString("base64") ?? null
    })
  );
  return Object.freeze({
    stored,
    inspect: () => adopt("inspect", inspect),
    reviewHash,
    async run(review) {
      if (configuration.action !== "finalize")
        throw Error("LINUX_FINALIZE_CLEANUP_SELECTION");
      if (used || primarySet || pending !== null)
        throw Error("LINUX_FINALIZE_CLEANUP_CONSUMED");
      used = true;
      return adopt("run", async () => {
        const actual = await inspect();
        if (reviewHash(actual) !== reviewHash(review))
          throw Error("LINUX_FINALIZE_CLEANUP_REVIEW_CHANGED");
        const snapshot = actual.snapshot, rawSnapshot = actual.rawSnapshot ?? Buffer.from(JSON.stringify(snapshot));
        if (rawSnapshot.length > CAP) throw Error("LINUX_FINALIZE_CLEANUP_SNAPSHOT_BOUND");
        let progress = actual.progress, rawState = actual.rawState, initialized = actual.kind === "resume", madeLedger = initialized, madeDisposal = initialized, madeSnapshot = initialized;
        const verify = () => {
          if (initialized) {
            const current = stored();
            if (!current.rawSnapshot.equals(rawSnapshot) || !current.rawState.equals(rawState))
              throw Error("LINUX_FINALIZE_CLEANUP_STATE_CHANGED");
          } else {
            parentReadback(snapshot, null);
            inventory(previous, snapshot.entries);
            if (madeLedger) {
              privateDirectory(ledger);
              const expected = [
                ...madeDisposal ? ["disposal"] : [],
                ...madeSnapshot ? ["snapshot.json"] : []
              ].sort();
              if (JSON.stringify(names(ledger, 4).sort()) !== JSON.stringify(expected))
                throw Error("LINUX_FINALIZE_CLEANUP_INITIALIZATION_CHANGED");
              if (madeDisposal) {
                privateDirectory(disposal);
                if (names(disposal, 1).length)
                  throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_DISPOSAL");
              }
              if (madeSnapshot && !parse(snapshotFile, CAP).raw.equals(
                rawSnapshot
              ))
                throw Error("LINUX_FINALIZE_CLEANUP_STATE_CHANGED");
            } else if (io.maybe(ledger))
              throw Error("LINUX_FINALIZE_CLEANUP_FOREIGN_STATE");
          }
        };
        const effect = async (name2, operation) => {
          await adopt("guard-" + name2, () => io.guard(clone3(snapshot)));
          verify();
          io.live();
          await adopt(name2, () => {
            const value = operation();
            lastReturn = value;
            if (value !== void 0)
              throw Error("LINUX_FINALIZE_CLEANUP_ASYNC_OR_VALUE");
          });
        };
        if (!initialized) {
          await effect("ledger-create", () => io.mkdir(ledger));
          madeLedger = true;
          await effect("disposal-create", () => io.mkdir(disposal));
          madeDisposal = true;
          await effect("snapshot-write", () => io.write(snapshotFile, rawSnapshot, true));
          madeSnapshot = true;
          progress = {
            schemaVersion: 1,
            snapshotSHA256: hash4(rawSnapshot),
            phase: "prepared",
            index: 0,
            leaf: "source"
          };
          const next = Buffer.from(JSON.stringify(progress));
          await effect("state-create", () => io.write(stateFile, next, true));
          rawState = next;
          initialized = true;
        }
        const save = async (next) => {
          const raw = Buffer.from(JSON.stringify(next));
          await effect("state-write", () => io.write(stateFile, raw, false, rawState));
          progress = next;
          rawState = raw;
        };
        if (progress.phase === "prepared" || progress.phase === "previous-issued") {
          if (io.maybe(previous)) {
            await save({ ...progress, phase: "previous-issued" });
            await effect(
              "previous-move",
              () => io.move(previous, payload, snapshot.entries.at(-1))
            );
          }
          await save({ ...progress, phase: "previous-retained" });
        }
        if (progress.phase === "previous-retained")
          await save({ ...progress, phase: "deleting" });
        while (progress.phase === "deleting" && progress.index < snapshot.entries.length) {
          const item = snapshot.entries[progress.index], from = payload + (item.path ? "/" + item.path : "");
          if (io.maybe(from)) {
            check(from, item);
            if (item.kind === "directory" && names(from, 1).length)
              throw Error("LINUX_FINALIZE_CLEANUP_DIRECTORY_NOT_EMPTY");
            await save({ ...progress, leaf: "move-issued" });
            await effect("entry-move", () => io.move(from, disposal + "/entry", item));
            await save({ ...progress, leaf: "staged" });
          }
          if (io.maybe(disposal + "/entry")) {
            check(disposal + "/entry", item);
            if (item.kind === "directory" && names(disposal + "/entry", 1).length)
              throw Error("LINUX_FINALIZE_CLEANUP_DIRECTORY_NOT_EMPTY");
            await save({ ...progress, leaf: "unlink-issued" });
            await effect("entry-remove", () => io.remove(disposal + "/entry", item));
          } else if (progress.leaf !== "unlink-issued")
            throw Error("LINUX_FINALIZE_CLEANUP_UNISSUED_ABSENCE");
          await save({ ...progress, index: progress.index + 1, leaf: "source" });
        }
        if (progress.phase === "deleting") await save({ ...progress, phase: "complete" });
        await adopt("guard-complete", () => io.guard(clone3(snapshot)));
        verify();
        io.live();
        const complete = stored();
        if (complete.progress.phase !== "complete")
          throw Error("LINUX_FINALIZE_CLEANUP_INCOMPLETE");
        return complete;
      });
    },
    diagnostics: () => Object.freeze({
      owner: owner2,
      primarySet,
      pending,
      retained: primarySet || pending !== null,
      complete: false
    })
  });
}

// ../hub/electron/linux-native-backend.ts
var copy3 = (value) => JSON.parse(JSON.stringify(value));
var hash5 = (text) => (0, import_node_crypto6.createHash)("sha256").update(text).digest("hex");
var sameInode = (a, b) => a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode && a.nlink === b.nlink;
var stable = (a, b) => sameInode(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
var inside4 = (root2, file) => file === root2 || file.startsWith(root2 + "/");
var id = (stat) => ({ dev: stat.dev, ino: stat.ino, uid: stat.uid });
var normalPath = (text) => typeof text === "string" && text.startsWith("/") && import_node_path6.default.posix.normalize(text) === text && !/[\\\x00-\x1f\x7f]/.test(text);
var PROC_TEXT = 8192;
var MAX_PIDS = 4096;
var MAX_ENTRIES2 = 20010;
function defaultOps() {
  return {
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
    uid: () => process.getuid(),
    euid: () => process.geteuid(),
    executable: process.execPath,
    now: () => performance.now(),
    uuid: import_node_crypto6.randomUUID,
    fs: physicalFS,
    server: () => (0, import_node_net.createServer)({ pauseOnConnect: true, allowHalfOpen: false }),
    later: (callback, milliseconds) => setTimeout(callback, milliseconds),
    cancel: clearTimeout,
    moveNoReplace: null
  };
}
function linuxProcIdentity(text, pid) {
  if (Buffer.byteLength(text) > PROC_TEXT || !text.startsWith(pid + " ("))
    throw Error("NATIVE_PROC_IDENTITY");
  const split = text.lastIndexOf(") "), fields7 = text.slice(split + 2).trim().split(/\s+/);
  if (split < 0 || fields7.length < 20 || !/^[A-Za-z]$/.test(fields7[0]) || !/^[1-9][0-9]{0,19}$/.test(fields7[19]))
    throw Error("NATIVE_PROC_IDENTITY");
  return { state: fields7[0], startTicks: fields7[19] };
}
var LINUX_SETUP_STANDARD_WINDOW_MS = 12e4;
function linuxSetupExecutionLimit(plan) {
  return plan.action === "finalize" && (plan.review.previous || plan.review.history?.cleanup) ? 15 * 6e4 : LINUX_SETUP_STANDARD_WINDOW_MS;
}
function createLinuxNativeBackend(input, window, supplied, sealInterruptionSelection) {
  const plan = checkedLinuxModelPlan(input);
  return createBackend(
    plan,
    window,
    supplied ?? defaultOps(),
    false,
    Boolean(plan.review.history),
    void 0,
    sealInterruptionSelection,
    linuxSetupExecutionLimit(plan)
  );
}
function createLinuxNativePreparationBackend(input, window, supplied, menuDataHome) {
  return createBackend(
    checkedLinuxModelConfiguration(input),
    window,
    supplied,
    true,
    false,
    menuDataHome
  );
}
function createBackend(selected, window, ops, preparing, retainedHistory = false, menuDataHome, sealInterruptionSelection, limitMs = LINUX_SETUP_STANDARD_WINDOW_MS) {
  let plan = selected;
  const continuation = preparing || retainedHistory;
  const fs2 = ops.fs, C = fs2.constants;
  if (ops.platform !== "linux" || ops.arch !== "x64") throw Error("NATIVE_UNSUPPORTED_PLATFORM");
  if (!Number.isFinite(window.startedMs) || !Number.isFinite(window.deadlineMs) || window.deadlineMs <= window.startedMs || window.deadlineMs - window.startedMs > limitMs)
    throw Error("NATIVE_WINDOW");
  window = { ...window };
  for (const name2 of ["O_NOFOLLOW", "O_NONBLOCK", "O_DIRECTORY", "O_EXCL", "O_CREAT"])
    if (!Number.isInteger(C[name2]) || C[name2] === 0) throw Error("NATIVE_REQUIRED_FLAG");
  const work = import_node_path6.default.posix.join(
    import_node_path6.default.posix.dirname(plan.root),
    ".DiagnosticHub-maintenance-" + hash5(plan.root).slice(0, 20)
  );
  const fixed = {
    root: plan.root,
    source: plan.host.sourceRoot,
    stage: work + "/stage-" + plan.transactionId,
    previous: work + "/previous-" + plan.transactionId,
    uid: plan.host.uid,
    key: "dh-linux-" + hash5(plan.host.uid + "\0" + plan.root)
  };
  let menuPaths = plan.menu ? linuxMenuPaths(plan, work) : null;
  const state = {
    failed: false,
    code: "UNSTARTED",
    pending: null,
    fds: /* @__PURE__ */ new Set(),
    dirs: /* @__PURE__ */ new Set(),
    servers: /* @__PURE__ */ new Set(),
    sockets: /* @__PURE__ */ new Set(),
    timers: /* @__PURE__ */ new Set(),
    allocations: /* @__PURE__ */ new Set(),
    lastReturned: null,
    primarySet: false,
    primary: void 0,
    releaseKnown: false,
    finalizeSubmitted: false,
    lateEvents: 0
  };
  let attempted = false, lease = null, leaseIdentity = null;
  let retainedCleanup = null;
  const cleanupReaders = /* @__PURE__ */ new Map();
  const fail = (code) => {
    state.failed = true;
    state.code = code;
    throw Error(code);
  };
  const gate = () => {
    if (state.failed) throw Error(state.code);
    const now = ops.now();
    if (!Number.isFinite(now) || now < window.startedMs || now >= window.deadlineMs)
      fail("NATIVE_DEADLINE");
  };
  let readSealInterruption = null;
  const sealInterruption = sealInterruptionSelection !== void 0 ? bindLinuxSealInterruption(
    sealInterruptionSelection,
    selected,
    () => {
      if (!readSealInterruption) return fail("NATIVE_FINALIZE_INTERRUPTION_STAGE");
      return readSealInterruption();
    }
  ) : null;
  const call = (stage, operation, retain = () => {
  }) => {
    gate();
    state.pending = stage;
    let value;
    try {
      value = operation();
    } catch (error) {
      if (!state.primarySet) {
        state.primarySet = true;
        state.primary = error;
      }
      return fail("NATIVE_IO_UNKNOWN");
    }
    state.lastReturned = value;
    retain(value);
    gate();
    state.pending = null;
    return value;
  };
  const maybeStat = (file) => call("lstat", () => {
    try {
      return fs2.lstatSync(file);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  });
  const stat = (file) => {
    const value = maybeStat(file);
    if (!value) fail("NATIVE_REQUIRED_PATH");
    return value;
  };
  const open2 = (file, flags, mode) => call(
    "open",
    () => fs2.openSync(file, flags, mode),
    (fd) => state.fds.add(fd)
  );
  const close = (fd) => call(
    "close",
    () => fs2.closeSync(fd),
    () => state.fds.delete(fd)
  );
  const fstat = (fd) => call("fstat", () => fs2.fstatSync(fd));
  const fdPath = (fd) => {
    if (!Number.isInteger(fd) || fd < 0 || !state.fds.has(fd)) return fail("NATIVE_FD_CUSTODY");
    return "/proc/self/fd/" + fd;
  };
  const plainDirectory = (value, logical, privateDirectory = false) => {
    if (!value.isDirectory() || value.isSymbolicLink() || !Number.isSafeInteger(value.dev) || !Number.isSafeInteger(value.ino) || value.ino <= 0 || value.dev < 0 || !Number.isSafeInteger(value.nlink) || value.nlink < 1 || (inside4(plan.host.home, logical) ? value.uid !== plan.host.uid : value.uid !== 0 && value.uid !== plan.host.uid) || (value.mode & 3602) !== 0 || privateDirectory && (value.mode & 63) !== 0)
      fail("NATIVE_DIRECTORY_IDENTITY");
  };
  const regular2 = (value, cap, privateFile) => {
    if (!value.isFile() || value.isSymbolicLink() || value.nlink !== 1 || value.uid !== plan.host.uid || !Number.isSafeInteger(value.ino) || value.ino <= 0 || !Number.isSafeInteger(value.dev) || value.dev < 0 || !Number.isFinite(value.mtimeMs) || !Number.isFinite(value.ctimeMs) || !Number.isSafeInteger(value.size) || value.size < 0 || value.size > cap || (value.mode & 3602) !== 0 || privateFile && (value.mode & 63) !== 0)
      fail("NATIVE_REGULAR_IDENTITY");
  };
  const pin = (directory) => {
    if (!normalPath(directory)) return fail("NATIVE_PATH");
    const held = [];
    let fd = open2("/", C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW | C.O_NONBLOCK), logical = "/";
    let before = fstat(fd);
    plainDirectory(before, logical);
    held.push({ fd, logical, before });
    for (const part of directory.split("/").filter(Boolean)) {
      logical = import_node_path6.default.posix.join(logical, part);
      fd = open2(
        fdPath(fd) + "/" + part,
        C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW | C.O_NONBLOCK
      );
      before = fstat(fd);
      plainDirectory(before, logical);
      held.push({ fd, logical, before });
    }
    const check = () => {
      for (const item of held)
        if (!sameInode(item.before, stat(item.logical)) || call("canonical-fd", () => fs2.realpathSync(fdPath(item.fd))) !== item.logical)
          fail("NATIVE_PARENT_CHANGED");
    };
    check();
    return {
      fd,
      check,
      acknowledgeDirectoryLinks(changes) {
        for (const item of held) {
          const delta = changes.filter((change) => change.path === item.logical).reduce((sum, change) => sum + change.delta, 0);
          if (!delta) continue;
          const active = fstat(item.fd);
          const expectedLinks = item.before.nlink === 1 ? 1 : item.before.nlink + delta;
          if (active.dev !== item.before.dev || active.ino !== item.before.ino || active.uid !== item.before.uid || active.mode !== item.before.mode || active.nlink !== expectedLinks || active.nlink < 1)
            fail("NATIVE_PARENT_CHANGED");
          item.before = active;
        }
        check();
      },
      finish() {
        check();
        for (const item of held.reverse()) close(item.fd);
      }
    };
  };
  const names = (directory, limit2) => {
    const parent = pin(directory), dir = call(
      "opendir",
      () => fs2.opendirSync(fdPath(parent.fd)),
      (value) => state.dirs.add(value)
    ), result = [];
    for (; ; ) {
      const entry3 = call("readdir", () => dir.readSync());
      if (!entry3) break;
      if (result.length >= limit2 || !entry3.name || /[\/\x00]/.test(entry3.name) || entry3.name === "." || entry3.name === "..")
        fail("NATIVE_INVENTORY_BOUND");
      result.push(entry3.name);
    }
    call(
      "closedir",
      () => dir.closeSync(),
      () => state.dirs.delete(dir)
    );
    parent.finish();
    return result.sort();
  };
  const read = (file, cap, privateFile = true, proc = false) => {
    const parent = pin(import_node_path6.default.posix.dirname(file)), anchored = fdPath(parent.fd) + "/" + import_node_path6.default.posix.basename(file), before = stat(anchored);
    regular2(before, proc ? Number.MAX_SAFE_INTEGER : cap, privateFile);
    const fd = open2(anchored, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK), active = fstat(fd);
    if (!sameInode(before, active)) fail("NATIVE_READ_CHANGED");
    const buffer = Buffer.alloc(cap + 1);
    let total = 0;
    while (total < buffer.length) {
      const count2 = call(
        "read",
        () => fs2.readSync(fd, buffer, total, buffer.length - total, total)
      );
      if (!count2) break;
      total += count2;
    }
    if (total > cap || !proc && total !== before.size || !stable(active, fstat(fd)) || !sameInode(before, stat(anchored)))
      fail("NATIVE_READ_CHANGED");
    close(fd);
    parent.finish();
    return buffer.subarray(0, total);
  };
  const json = (file, cap = 16384) => {
    try {
      return JSON.parse(read(file, cap).toString("utf8"));
    } catch {
      return fail("NATIVE_METADATA");
    }
  };
  const manifest2 = (value) => {
    const result = validateInstallationManifest(value);
    if (result.layout !== "linux-folder" || result.platform !== "linux" || result.arch !== "x64" || result.files.some((file) => file.kind !== "file"))
      return fail("NATIVE_LAYOUT");
    return result;
  };
  const manifestHash = (value) => hash5(JSON.stringify(value));
  const fileHash = (file, expectedBytes, snapshots) => {
    const parent = pin(import_node_path6.default.posix.dirname(file)), anchored = fdPath(parent.fd) + "/" + import_node_path6.default.posix.basename(file), before = stat(anchored);
    regular2(before, expectedBytes, false);
    if (before.size !== expectedBytes) fail("NATIVE_PAYLOAD_SIZE");
    const fd = open2(anchored, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK), active = fstat(fd), buffer = Buffer.alloc(65536), digest3 = (0, import_node_crypto6.createHash)("sha256");
    if (!sameInode(before, active)) fail("NATIVE_PAYLOAD_CHANGED");
    let total = 0;
    for (; ; ) {
      const count2 = call(
        "hash-read",
        () => fs2.readSync(
          fd,
          buffer,
          0,
          Math.min(buffer.length, expectedBytes - total + 1),
          total
        )
      );
      if (!count2) break;
      total += count2;
      if (total > expectedBytes) fail("NATIVE_PAYLOAD_SIZE");
      digest3.update(buffer.subarray(0, count2));
    }
    if (total !== expectedBytes || !stable(active, fstat(fd)) || !sameInode(before, stat(anchored)))
      fail("NATIVE_PAYLOAD_CHANGED");
    close(fd);
    parent.finish();
    snapshots?.set(file, before);
    return digest3.digest("hex");
  };
  const inventory = (directory, release, extra) => {
    const files = /* @__PURE__ */ new Set([...release.files.map((file) => file.path), ...extra]), dirs = /* @__PURE__ */ new Set();
    for (const name2 of files) {
      let item = import_node_path6.default.posix.dirname(name2);
      while (item !== ".") {
        dirs.add(item);
        item = import_node_path6.default.posix.dirname(item);
      }
    }
    let count2 = 0;
    const snapshots = /* @__PURE__ */ new Map();
    const visit = (current) => {
      snapshots.set(current, stat(current));
      for (const name2 of names(current, MAX_ENTRIES2)) {
        if (++count2 > MAX_ENTRIES2) fail("NATIVE_INVENTORY_BOUND");
        const file = import_node_path6.default.posix.join(current, name2), relative = import_node_path6.default.posix.relative(directory, file), currentStat = stat(file);
        if (currentStat.isDirectory() && !currentStat.isSymbolicLink() && dirs.has(relative)) {
          plainDirectory(currentStat, file);
          visit(file);
        } else if (!files.has(relative)) fail("NATIVE_FOREIGN_CONTENT");
        else regular2(currentStat, 2 * 1024 ** 3, false);
      }
    };
    visit(directory);
    for (const file of release.files) {
      if (file.kind !== "file" || fileHash(import_node_path6.default.posix.join(directory, file.path), file.bytes, snapshots) !== file.sha256)
        fail("NATIVE_PAYLOAD_CHECKSUM");
    }
    for (const [file, before] of snapshots)
      if (!stable(before, stat(file))) fail("NATIVE_INVENTORY_CHANGED");
  };
  const procOwner = () => {
    if (ops.platform !== "linux" || ops.arch !== "x64" || call("uid", ops.uid) !== plan.host.uid || call("euid", ops.euid) !== plan.host.uid || ops.pid !== plan.owner.pid)
      fail("NATIVE_HOST_IDENTITY");
    const file = "/proc/" + ops.pid, parsed = linuxProcIdentity(
      read(file + "/stat", PROC_TEXT, false, true).toString("utf8"),
      ops.pid
    );
    const executable = call("self-exe", () => fs2.readlinkSync(file + "/exe"));
    if (parsed.state === "Z" || parsed.startTicks !== plan.owner.startTicks || executable !== ops.executable || executable !== plan.owner.executable)
      fail("NATIVE_HOST_IDENTITY");
    if (linuxProcIdentity(
      read(file + "/stat", PROC_TEXT, false, true).toString("utf8"),
      ops.pid
    ).startTicks !== parsed.startTicks)
      fail("NATIVE_HOST_IDENTITY");
    return copy3(plan.owner);
  };
  const scopeCheck = (scope) => {
    if (JSON.stringify(scope) !== JSON.stringify(fixed) && (Object.keys(scope).length !== Object.keys(fixed).length || Object.keys(fixed).some(
      (key) => scope[key] !== fixed[key]
    )))
      fail("NATIVE_SCOPE");
  };
  const parents = () => {
    const expected = /* @__PURE__ */ new Set(["/"]);
    for (const target of [
      import_node_path6.default.posix.dirname(plan.root),
      plan.host.sourceRoot,
      plan.host.appData,
      ...plan.menu ? [import_node_path6.default.posix.join(plan.menu.dataHome, "applications")] : []
    ]) {
      let current = target;
      for (; ; ) {
        expected.add(current);
        if (current === "/") break;
        current = import_node_path6.default.posix.dirname(current);
      }
    }
    return [...expected].sort().map((file) => {
      const anchored = pin(file), value = fstat(anchored.fd);
      anchored.finish();
      return { path: file, ...id(value), mode: value.mode };
    });
  };
  const payload = (directory) => {
    const before = maybeStat(directory);
    if (!before) return null;
    plainDirectory(before, directory, true);
    const record2 = validateInstallationRecord(json(directory + "/" + INSTALLATION_RECORD));
    const raw = read(directory + "/" + INSTALLATION_MANIFEST, MAX_INSTALLATION_MANIFEST_BYTES), release = manifest2(JSON.parse(raw.toString("utf8")));
    const owner2 = json(directory + "/" + SETUP_OWNER), options = owner2?.options;
    if (record2.profile !== "dedicated" || record2.manifestSHA256 !== hash5(raw) || record2.installationId !== plan.installationId || owner2?.schemaVersion !== 1 || owner2.product !== INSTALLATION_PRODUCT || owner2.root !== plan.root || owner2.installationId !== record2.installationId || typeof owner2.transactionId !== "string" || !/^[a-f0-9-]{36}$/.test(owner2.transactionId) || !Array.isArray(owner2.integrations) || owner2.integrations.length > 1 || !plan.menu && owner2.integrations.length !== 0 || !options || Object.keys(options).length !== 3 || !["startMenu", "desktop", "launch"].every((key) => typeof options[key] === "boolean") || Object.keys(owner2).some(
      (key) => ![
        "schemaVersion",
        "product",
        "root",
        "installationId",
        "transactionId",
        "options",
        "integrations"
      ].includes(key)
    ))
      fail("NATIVE_OWNERSHIP");
    const menuRecord = owner2.integrations.length === 1 ? checkedLinuxMenuRecord(owner2.integrations[0], plan) : void 0;
    if (menuRecord && (!options.startMenu || options.desktop || options.launch))
      fail("NATIVE_MENU_OPTIONS");
    inventory(directory, release, [INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER]);
    if (!stable(before, stat(directory))) fail("NATIVE_SLOT_CHANGED");
    return {
      identity: id(before),
      ...menuRecord ? { menu: copy3(menuRecord) } : {},
      manifest: release,
      verifiedManifestSHA256: manifestHash(release),
      installationId: record2.installationId,
      transactionId: owner2.transactionId,
      root: plan.root,
      profile: import_node_path6.default.posix.join(
        plan.host.appData,
        "DiagnosticHub",
        "profiles",
        record2.installationId
      )
    };
  };
  const activity = (retained5 = []) => {
    const locations = {
      root: fixed.root,
      stage: fixed.stage,
      previous: fixed.previous,
      ...Object.fromEntries(retained5.map((file, index) => ["retained-" + index, file]))
    };
    const result = {
      root: "inactive",
      stage: "inactive",
      previous: "inactive",
      ...Object.fromEntries(
        retained5.map((_, index) => ["retained-" + index, "inactive"])
      )
    };
    const unknown = () => Object.fromEntries(Object.keys(locations).map((key) => [key, "unknown"]));
    const before = names("/proc", MAX_PIDS + 1024).filter((name2) => /^[1-9][0-9]*$/.test(name2));
    if (before.length > MAX_PIDS) return unknown();
    for (const text of before) {
      const directory = "/proc/" + text, owner2 = maybeStat(directory);
      if (!owner2) return unknown();
      if (owner2.uid !== plan.host.uid) continue;
      const first = linuxProcIdentity(
        read(directory + "/stat", PROC_TEXT, false, true).toString("utf8"),
        Number(text)
      );
      if (first.state === "Z") continue;
      const executable = call("proc-exe", () => {
        try {
          return fs2.readlinkSync(directory + "/exe");
        } catch (error) {
          if (["ENOENT", "EACCES", "EPERM"].includes(
            error.code ?? ""
          ))
            return null;
          throw error;
        }
      });
      if (executable === null || !normalPath(executable)) return unknown();
      const last = linuxProcIdentity(
        read(directory + "/stat", PROC_TEXT, false, true).toString("utf8"),
        Number(text)
      );
      if (first.startTicks !== last.startTicks || !sameInode(owner2, stat(directory)))
        return unknown();
      for (const [slot, location] of Object.entries(locations))
        if (inside4(location, executable)) result[slot] = "active";
    }
    if (JSON.stringify(before) !== JSON.stringify(
      names("/proc", MAX_PIDS + 1024).filter((name2) => /^[1-9][0-9]*$/.test(name2))
    ))
      return unknown();
    return result;
  };
  const menuFile = (file) => {
    const parent = pin(import_node_path6.default.posix.dirname(file));
    const anchored = fdPath(parent.fd) + "/" + import_node_path6.default.posix.basename(file);
    const before = maybeStat(anchored);
    if (before === null) {
      parent.finish();
      return null;
    }
    regular2(before, 8192, false);
    const bytes = read(file, 8192, false);
    if (bytes.length === 0 || !stable(before, stat(anchored))) fail("NATIVE_MENU_CHANGED");
    parent.finish();
    return { identity: id(before), bytes: bytes.length, sha256: hash5(bytes) };
  };
  const sourceObservation = () => {
    procOwner();
    const sourceStat = stat(plan.host.sourceRoot);
    plainDirectory(sourceStat, plan.host.sourceRoot);
    const release = manifest2(
      json(plan.host.sourceRoot + "/" + SETUP_PAYLOAD, MAX_INSTALLATION_MANIFEST_BYTES)
    );
    if (release.version !== plan.host.version) fail("NATIVE_SOURCE_VERSION");
    inventory(plan.host.sourceRoot, release, [SETUP_PAYLOAD]);
    if (!stable(sourceStat, stat(plan.host.sourceRoot))) fail("NATIVE_SOURCE_CHANGED");
    return {
      identity: id(sourceStat),
      manifest: release,
      verifiedManifestSHA256: manifestHash(release)
    };
  };
  const observe = (scope, traceStartup = false) => {
    scopeCheck(scope);
    if (plan.action !== "uninstall-current") {
      if (maybeStat(work + "-uninstall") && !completedRemoval)
        return fail("NATIVE_REMOVAL_PENDING_OR_RETAINED");
      completedRemoval?.completed();
    }
    const source2 = sourceObservation();
    if (traceStartup) privateStartupOffset("POST_SOURCE");
    const workStat = maybeStat(work);
    let journal = null;
    let journalOriginal = null;
    let completed = null;
    let lineage = [];
    if (workStat) {
      plainDirectory(workStat, work, true);
      const entries = names(
        work,
        (menuPaths ? 5 : 3) + (continuation ? 1 + MAX_LINUX_RETAINED_GENERATIONS * 2 : 0)
      );
      if (!continuation) {
        const legacy = /* @__PURE__ */ new Set([
          "journal.json",
          import_node_path6.default.posix.basename(fixed.stage),
          import_node_path6.default.posix.basename(fixed.previous),
          ...menuPaths ? ["menu-candidate.desktop", "menu-previous.desktop"] : []
        ]);
        if (entries.some((name2) => !legacy.has(name2))) fail("NATIVE_FOREIGN_MAINTENANCE");
      }
      if (continuation && maybeStat(work + "/completed-journal.json")) {
        const bytes = read(work + "/completed-journal.json", 8192);
        completed = {
          journal: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
          base64: bytes.toString("base64"),
          sha256: hash5(bytes)
        };
      }
      if (maybeStat(work + "/journal.json")) {
        if (continuation) {
          const bytes = read(work + "/journal.json", 8192);
          journal = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          journalOriginal = { base64: bytes.toString("base64"), sha256: hash5(bytes) };
        } else journal = json(work + "/journal.json");
      } else if (!completed && !state.allocations.has(work) && !(plan.action === "finalize" && maybeStat(work + "-finalize-" + plan.transactionId + "/seal-intent.json")))
        fail("NATIVE_FOREIGN_MAINTENANCE");
      const archives = entries.filter(
        (name2) => /^retained-journal-[a-f0-9-]{36}\.json$/.test(name2)
      );
      if (archives.length > MAX_LINUX_RETAINED_GENERATIONS || archives.length && (!completed || menuPaths))
        fail("NATIVE_RETAINED_HISTORY");
      const unordered = archives.map((name2) => {
        const bytes = read(work + "/" + name2, 8192), saved = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes)
        );
        if (typeof saved.transactionId !== "string" || name2 !== "retained-journal-" + saved.transactionId + ".json" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
          saved.transactionId
        ))
          return fail("NATIVE_RETAINED_HISTORY");
        const previous = payload(work + "/previous-" + saved.transactionId);
        if (!previous) return fail("NATIVE_RETAINED_HISTORY");
        return {
          archived: true,
          base64: bytes.toString("base64"),
          sha256: hash5(bytes),
          journal: saved,
          previous,
          activity: "inactive"
        };
      });
      let preceding = completed?.journal;
      while (unordered.length) {
        const next = unordered.filter(
          (entry3) => entry3.previous.transactionId === preceding?.transactionId && entry3.journal.previousSHA256 === preceding?.candidateSHA256
        );
        if (next.length !== 1) fail("NATIVE_RETAINED_CHAIN");
        const selected2 = next[0];
        lineage.push(selected2);
        unordered.splice(unordered.indexOf(selected2), 1);
        preceding = selected2.journal;
      }
      if (continuation && completed && journal && journal.transactionId !== plan.transactionId && journal.phase === "candidate-active" && journal.previousSHA256 !== null) {
        if (menuPaths || lineage.length >= MAX_LINUX_RETAINED_GENERATIONS || !journalOriginal)
          fail("NATIVE_RETAINED_HISTORY");
        const previous = payload(work + "/previous-" + journal.transactionId);
        if (!previous) fail("NATIVE_RETAINED_HISTORY");
        lineage.push({
          archived: false,
          ...journalOriginal,
          journal,
          previous,
          activity: "inactive"
        });
      }
      const allowed = /* @__PURE__ */ new Set([
        "journal.json",
        ...continuation ? ["completed-journal.json"] : [],
        import_node_path6.default.posix.basename(fixed.stage),
        import_node_path6.default.posix.basename(fixed.previous),
        ...menuPaths ? ["menu-candidate.desktop", "menu-previous.desktop"] : [],
        ...lineage.flatMap((entry3) => [
          "previous-" + entry3.journal.transactionId,
          ...entry3.archived ? ["retained-journal-" + entry3.journal.transactionId + ".json"] : []
        ])
      ]);
      if (entries.some((name2) => !allowed.has(name2))) fail("NATIVE_FOREIGN_MAINTENANCE");
    }
    const sampledActivity = activity(
      lineage.map((entry3) => work + "/previous-" + entry3.journal.transactionId)
    );
    if (traceStartup) privateStartupOffset("POST_ACTIVITY");
    lineage = lineage.map((entry3, index) => ({
      ...entry3,
      activity: sampledActivity["retained-" + index]
    }));
    const cleanupTransaction = journal && maybeStat(work + "-finalize-" + journal.transactionId) ? journal.transactionId : journal?.phase === "candidate-confirmed" ? journal.transactionId : completed?.journal.phase === "candidate-confirmed" ? completed.journal.transactionId : plan.action === "finalize" && maybeStat(work + "-finalize-" + plan.transactionId + "/seal-intent.json") ? plan.transactionId : null;
    let cleanup;
    if (cleanupTransaction) {
      let reader = cleanupReaders.get(cleanupTransaction);
      if (!reader) {
        reader = cleanupController(cleanupTransaction);
        cleanupReaders.set(cleanupTransaction, reader);
      }
      const stored = reader.stored();
      if (!stored.progress || !stored.rawSnapshot)
        return fail("NATIVE_FINALIZE_LEDGER_REQUIRED");
      cleanup = {
        configuration: copy3(stored.snapshot.configuration),
        initial: copy3(stored.snapshot.initial),
        snapshotSHA256: hash5(stored.rawSnapshot),
        entries: stored.snapshot.entries.length,
        progress: {
          phase: stored.progress.phase,
          index: stored.progress.index,
          leaf: stored.progress.leaf
        },
        ...stored.seal ? { seal: { intentSHA256: stored.seal.intentSHA256, state: stored.seal.state } } : {}
      };
      const initial3 = stored.snapshot.initial, original = initial3.history.journalOriginal, initialCompleted = initial3.history.completed, ledger = work + "-finalize-" + cleanupTransaction;
      const savedCurrent = ledger + "/original-journal.json", savedCompleted = ledger + "/original-completed-journal.json";
      if (stored.seal || journal?.phase === "candidate-confirmed" && journal.transactionId === cleanupTransaction || completed?.journal.phase === "candidate-confirmed" && completed.journal.transactionId === cleanupTransaction) {
        if (stored.progress.phase !== "complete" || read(savedCurrent, 8192).toString("base64") !== original.base64 || read(savedCompleted, 8192).toString("base64") !== initialCompleted.base64)
          return fail("NATIVE_FINALIZE_ANCHOR_ORIGINALS");
      }
    }
    const view = {
      parents: parents(),
      source: source2,
      root: (() => {
        const installed = payload(fixed.root);
        if (traceStartup) privateStartupOffset("POST_INSTALLED");
        return installed;
      })(),
      stage: payload(fixed.stage),
      previous: payload(fixed.previous),
      journal,
      ...continuation ? {
        history: {
          journalOriginal,
          completed,
          ...lineage.length ? { lineage } : {},
          ...cleanup ? { cleanup } : {}
        }
      } : {},
      activity: {
        root: sampledActivity.root,
        stage: sampledActivity.stage,
        previous: sampledActivity.previous
      },
      ...menuPaths ? {
        menu: {
          current: menuFile(menuPaths.current),
          candidate: workStat ? menuFile(menuPaths.candidate) : null,
          previous: workStat ? menuFile(menuPaths.previous) : null
        }
      } : {}
    };
    checkedLinuxModelView(
      {
        ...copy3(view),
        activity: { root: "inactive", stage: "inactive", previous: "inactive" },
        ...view.history?.lineage ? {
          history: {
            ...view.history,
            lineage: view.history.lineage.map((entry3) => ({
              ...entry3,
              activity: "inactive"
            }))
          }
        } : {}
      },
      plan
    );
    return view;
  };
  const wait = (submit) => {
    gate();
    state.pending = "kernel-event";
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      try {
        timer = call(
          "timer-create",
          () => ops.later(() => {
            if (timer !== void 0) state.timers.delete(timer);
            if (settled) return;
            settled = true;
            state.failed = true;
            state.code = "NATIVE_DEADLINE";
            reject(Error(state.code));
          }, window.deadlineMs - ops.now()),
          (value) => state.timers.add(value)
        );
      } catch {
        reject(Error(state.code));
        return;
      }
      const done = (error, value, thrown = false) => {
        const failure = thrown || error !== null && error !== void 0;
        if ((failure || settled) && !state.primarySet) {
          state.primarySet = true;
          state.primary = error;
        }
        if (settled) {
          state.lateEvents++;
          state.failed = true;
          state.code = "NATIVE_LATE_EVENT";
          return;
        }
        settled = true;
        try {
          gate();
          call(
            "timer-cancel",
            () => ops.cancel(timer),
            () => state.timers.delete(timer)
          );
        } catch {
          state.failed = true;
          state.code = "NATIVE_TIMER_UNKNOWN";
          reject(Error(state.code));
          return;
        }
        if (failure) {
          state.failed = true;
          state.code = "NATIVE_KERNEL_UNKNOWN";
          reject(Error(state.code));
          return;
        }
        state.lastReturned = value;
        try {
          gate();
          state.pending = null;
          resolve(value);
        } catch (failure2) {
          reject(failure2);
        }
      };
      try {
        gate();
        submit((error, value) => done(error, value));
      } catch (error) {
        done(error, void 0, true);
      }
    });
  };
  const kernel = {
    async acquire(wanted) {
      gate();
      if (attempted) return fail("NATIVE_RESERVATION_CONSUMED");
      attempted = true;
      const owner2 = procOwner();
      if (wanted.root !== fixed.root || wanted.uid !== fixed.uid || wanted.key !== fixed.key || JSON.stringify(wanted.owner) !== JSON.stringify(owner2))
        return fail("NATIVE_RESERVATION_BINDING");
      const server = call("server-create", ops.server, (value) => state.servers.add(value)), endpoint = "\0" + fixed.key;
      server.on("connection", (socket) => {
        state.sockets.add(socket);
        try {
          socket.on("error", () => {
          });
          gate();
          socket.once("close", () => state.sockets.delete(socket));
          gate();
          socket.destroy();
          gate();
        } catch {
          state.failed = true;
          if (state.code === "UNSTARTED") state.code = "NATIVE_CONNECTION_UNKNOWN";
        }
      });
      const available = await wait((done) => {
        server.on("error", (error) => {
          if (error.code === "EADDRINUSE" && !server.listening && !lease)
            done(null, false);
          else {
            state.failed = true;
            state.code = "NATIVE_KERNEL_UNKNOWN";
            done(error);
          }
        });
        server.once("listening", () => done(null, true));
        server.listen({ path: endpoint, exclusive: true, backlog: 1 });
      });
      if (!available) return null;
      if (!server.listening || server.address() !== endpoint)
        return fail("NATIVE_RESERVATION_ADDRESS");
      const identity4 = { ...copy3(wanted), token: call("reservation-token", ops.uuid) };
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        identity4.token
      ))
        return fail("NATIVE_RESERVATION_TOKEN");
      leaseIdentity = copy3(identity4);
      lease = { identity: copy3(identity4), handle: server };
      return { identity: copy3(identity4), handle: server };
    },
    async current(handle) {
      gate();
      procOwner();
      if (!lease || !leaseIdentity || lease.handle !== handle || !handle.listening || handle.address() !== "\0" + fixed.key)
        return fail("NATIVE_RESERVATION_LOST");
      return copy3(leaseIdentity);
    },
    async release(handle, expected) {
      const current = await this.current(handle);
      if (JSON.stringify(current) !== JSON.stringify(expected))
        return fail("NATIVE_RESERVATION_RELEASE_BINDING");
      await wait((done) => handle.close((error) => done(error)));
      state.pending = "server-close-state";
      let closed;
      try {
        const server = handle;
        closed = state.sockets.size === 0 && !server.listening;
        if (closed) {
          const address = server.address();
          closed = address === null || address === "\0" + fixed.key;
        }
      } catch (error) {
        if (!state.primarySet) {
          state.primarySet = true;
          state.primary = error;
        }
        return fail("NATIVE_RELEASE_UNCERTAIN");
      }
      state.lastReturned = closed;
      state.pending = null;
      if (closed) {
        state.servers.delete(handle);
        lease = null;
        leaseIdentity = null;
        state.releaseKnown = true;
      }
      gate();
      if (!closed) fail("NATIVE_RELEASE_UNCERTAIN");
      return true;
    }
  };
  const protect = async (operation) => {
    try {
      gate();
      const value = await operation();
      gate();
      return value;
    } catch (error) {
      if (!state.primarySet) {
        state.primarySet = true;
        state.primary = error;
      }
      if (!state.failed) {
        state.failed = true;
        state.code = "NATIVE_REFUSAL";
      }
      throw Error(state.code);
    }
  };
  const guard = async (scope, expected) => {
    scopeCheck(scope);
    if (!lease || !leaseIdentity) return fail("NATIVE_RESERVATION_REQUIRED");
    await kernel.current(lease.handle);
    const captured = checkedLinuxModelView(expected, plan), actual = observe(scope);
    checkedLinuxModelView(actual, plan);
    if (linuxModelReviewSHA256(actual) !== linuxModelReviewSHA256(captured))
      fail("NATIVE_REVIEW_CHANGED");
    return captured;
  };
  const requireMutation = () => {
    gate();
    if (!ops.moveNoReplace) fail("NATIVE_ATOMIC_MOVE_UNAVAILABLE");
  };
  const space = (view, copying) => {
    const parent = pin(import_node_path6.default.posix.dirname(plan.root));
    const available = call("statfs", () => fs2.statfsSync(fdPath(parent.fd)));
    if (!Number.isSafeInteger(available.bavail) || available.bavail < 0 || !Number.isSafeInteger(available.bsize) || available.bsize <= 0)
      fail("NATIVE_SPACE_UNSUPPORTED");
    const bytes = view.source.manifest.files.reduce(
      (total, file) => total + (file.kind === "file" ? file.bytes : 0),
      0
    );
    const required = copying ? bytes * 3 + 64 * 1024 ** 2 : 65536;
    if (BigInt(available.bavail) * BigInt(available.bsize) < BigInt(required))
      fail("NATIVE_SPACE");
    parent.finish();
  };
  const mkdirNew = (directory) => {
    const parent = pin(import_node_path6.default.posix.dirname(directory));
    parent.check();
    call(
      "mkdir-exclusive",
      () => fs2.mkdirSync(fdPath(parent.fd) + "/" + import_node_path6.default.posix.basename(directory), {
        mode: 448
      }),
      () => state.allocations.add(directory)
    );
    plainDirectory(stat(directory), directory, true);
    parent.acknowledgeDirectoryLinks([{ path: import_node_path6.default.posix.dirname(directory), delta: 1 }]);
    call("parent-sync", () => fs2.fsyncSync(parent.fd));
    parent.finish();
  };
  const write = (file, bytes, exclusive, prior, mode = 384, cap = MAX_INSTALLATION_MANIFEST_BYTES, expected) => {
    if (bytes.length > cap) return fail("NATIVE_WRITE_BOUND");
    const parent = pin(import_node_path6.default.posix.dirname(file)), anchored = fdPath(parent.fd) + "/" + import_node_path6.default.posix.basename(file), before = maybeStat(anchored);
    if (exclusive ? before !== null : before === null) return fail("NATIVE_WRITE_OWNERSHIP");
    if (before) regular2(before, cap, true);
    const fd = open2(
      anchored,
      C.O_RDWR | C.O_NOFOLLOW | C.O_NONBLOCK | (exclusive ? C.O_CREAT | C.O_EXCL : 0),
      mode
    ), active = fstat(fd);
    regular2(active, cap, true);
    if (before && !sameInode(before, active)) fail("NATIVE_WRITE_CHANGED");
    if (expected && (active.dev !== expected.dev || active.ino !== expected.ino || active.uid !== expected.uid || active.mode !== expected.mode))
      fail("NATIVE_WRITE_EXPECTED_IDENTITY");
    if (prior) {
      const old = Buffer.alloc(prior.length + 1);
      let total2 = 0;
      while (total2 < old.length) {
        const count3 = call(
          "journal-read",
          () => fs2.readSync(fd, old, total2, old.length - total2, total2)
        );
        if (!count3) break;
        total2 += count3;
      }
      if (total2 !== prior.length || !old.subarray(0, total2).equals(prior) || !stable(active, fstat(fd)))
        fail("NATIVE_JOURNAL_CHANGED");
    }
    parent.check();
    let total = 0;
    while (total < bytes.length) {
      const count3 = call(
        "write",
        () => fs2.writeSync(fd, bytes, total, Math.min(65536, bytes.length - total), total)
      );
      if (count3 <= 0) fail("NATIVE_WRITE_PROGRESS");
      total += count3;
    }
    call("truncate", () => fs2.ftruncateSync(fd, bytes.length));
    call("file-sync", () => fs2.fsyncSync(fd));
    const check = Buffer.alloc(bytes.length + 1);
    let count2 = 0;
    while (count2 < check.length) {
      const size = call(
        "write-readback",
        () => fs2.readSync(fd, check, count2, check.length - count2, count2)
      );
      if (!size) break;
      count2 += size;
    }
    if (count2 !== bytes.length || !check.subarray(0, count2).equals(bytes) || !sameInode(active, fstat(fd)) || !sameInode(active, stat(anchored)))
      fail("NATIVE_WRITE_READBACK");
    call("parent-sync", () => fs2.fsyncSync(parent.fd));
    close(fd);
    parent.finish();
  };
  const copyFile2 = (sourceFile, target, bytes, sha256) => {
    const sourceParent = pin(import_node_path6.default.posix.dirname(sourceFile)), destinationParent = pin(import_node_path6.default.posix.dirname(target));
    const sourcePath = fdPath(sourceParent.fd) + "/" + import_node_path6.default.posix.basename(sourceFile), targetPath = fdPath(destinationParent.fd) + "/" + import_node_path6.default.posix.basename(target);
    const before = stat(sourcePath);
    regular2(before, bytes, false);
    if (before.size !== bytes) fail("NATIVE_COPY_SIZE");
    const wantedMode = before.mode & 511;
    if ((wantedMode & 256) === 0) fail("NATIVE_COPY_MODE");
    const inputFD = open2(sourcePath, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
    if (!stable(before, fstat(inputFD))) fail("NATIVE_COPY_CHANGED");
    const outputFD = open2(
      targetPath,
      C.O_RDWR | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW | C.O_NONBLOCK,
      384
    );
    const created = fstat(outputFD);
    regular2(created, bytes, true);
    if (created.size !== 0 || !sameInode(created, stat(targetPath)))
      fail("NATIVE_COPY_CHANGED");
    const digest3 = (0, import_node_crypto6.createHash)("sha256"), buffer = Buffer.alloc(65536);
    let total = 0;
    for (; ; ) {
      sourceParent.check();
      destinationParent.check();
      const count2 = call(
        "copy-read",
        () => fs2.readSync(inputFD, buffer, 0, Math.min(buffer.length, bytes - total + 1), total)
      );
      if (!count2) break;
      if (total + count2 > bytes) fail("NATIVE_COPY_SIZE");
      digest3.update(buffer.subarray(0, count2));
      let written2 = 0;
      while (written2 < count2) {
        const amount = call(
          "copy-write",
          () => fs2.writeSync(outputFD, buffer, written2, count2 - written2, total + written2)
        );
        if (amount <= 0) fail("NATIVE_WRITE_PROGRESS");
        written2 += amount;
      }
      total += count2;
    }
    if (total !== bytes || digest3.digest("hex") !== sha256 || !stable(before, fstat(inputFD)) || !sameInode(before, stat(sourcePath)) || !sameInode(created, stat(targetPath)))
      fail("NATIVE_COPY_CHANGED");
    destinationParent.check();
    const written = fstat(outputFD);
    if (!sameInode(created, written) || written.size !== bytes || !stable(written, stat(targetPath)))
      fail("NATIVE_COPY_CHANGED");
    if ((written.mode & 511) !== wantedMode)
      call("copy-mode", () => fs2.fchmodSync(outputFD, wantedMode));
    const expected = { ...written, mode: written.mode & ~511 | wantedMode };
    const synced = fstat(outputFD);
    regular2(synced, bytes, false);
    if (!sameInode(expected, synced) || synced.size !== bytes || !stable(synced, stat(targetPath)))
      fail("NATIVE_COPY_MODE");
    call("file-sync", () => fs2.fsyncSync(outputFD));
    if (!stable(synced, fstat(outputFD)) || !stable(synced, stat(targetPath)))
      fail("NATIVE_COPY_CHANGED");
    call("parent-sync", () => fs2.fsyncSync(destinationParent.fd));
    close(outputFD);
    close(inputFD);
    sourceParent.finish();
    destinationParent.finish();
    if (fileHash(target, bytes) !== sha256) fail("NATIVE_COPY_READBACK");
  };
  const cleanupController = (transactionId, live = () => fail("NATIVE_FINALIZE_LIVE_REQUIRED"), observeOwner = async () => fail("NATIVE_FINALIZE_LIVE_REQUIRED")) => {
    const configuration = checkedLinuxModelConfiguration({
      host: plan.host,
      root: plan.root,
      action: "finalize",
      transactionId,
      installationId: plan.installationId,
      owner: plan.owner,
      ...plan.menu ? { menu: plan.menu } : {}
    }), ledger = work + "-finalize-" + transactionId, previous = work + "/previous-" + transactionId, payloadRoot = ledger + "/payload", disposalRoot = ledger + "/disposal", selectedSource = sourceObservation();
    const match = (value, expected) => !value.isSymbolicLink() && value.dev === expected.dev && value.ino === expected.ino && value.uid === expected.uid && value.mode === expected.mode && (expected.kind === "file" ? value.isFile() && value.nlink === 1 && value.size === expected.bytes : value.isDirectory() && value.nlink > 0);
    const checkLive = () => {
      gate();
      procOwner();
      live();
    };
    return createLinuxRetainedCleanup({
      configuration: () => copy3(configuration),
      async initial() {
        const actual = observe(copy3(fixed));
        if (actual.activity.root !== "active" || actual.activity.stage !== "inactive" || actual.activity.previous !== "inactive")
          return fail("NATIVE_FINALIZE_ACTIVITY");
        return {
          ...actual,
          activity: {
            root: "inactive",
            stage: "inactive",
            previous: "inactive"
          }
        };
      },
      stat,
      maybe: maybeStat,
      names,
      read,
      hash: fileHash,
      async guard(snapshot) {
        if (!lease || !leaseIdentity) return fail("NATIVE_RESERVATION_REQUIRED");
        await kernel.current(lease.handle);
        await observeOwner();
        gate();
        procOwner();
        const sampled = activity([previous, payloadRoot, disposalRoot]);
        if (sampled.root !== "active" || Object.entries(sampled).some(
          ([slot, value]) => slot !== "root" && value !== "inactive"
        ))
          return fail("NATIVE_FINALIZE_ACTIVITY");
        if (JSON.stringify(payload(fixed.root)) !== JSON.stringify(snapshot.initial.root) || JSON.stringify(sourceObservation()) !== JSON.stringify(selectedSource) || selectedSource.verifiedManifestSHA256 !== snapshot.initial.source.verifiedManifestSHA256)
          return fail("NATIVE_FINALIZE_CURRENT_CHANGED");
        parents();
        const original = snapshot.initial.history.journalOriginal, originalJournal2 = snapshot.initial.journal, completed = snapshot.initial.history.completed, currentBytes = read(work + "/journal.json", 8192).toString("base64"), confirmedBytes = Buffer.from(
          JSON.stringify({ ...originalJournal2, phase: "candidate-confirmed" })
        ).toString("base64");
        if (currentBytes !== original.base64 && currentBytes !== confirmedBytes)
          return fail("NATIVE_FINALIZE_ORIGINAL");
        const originalCompleted = work + "/completed-journal.json", savedCompleted = ledger + "/original-completed-journal.json";
        if (Boolean(maybeStat(originalCompleted)) === Boolean(maybeStat(savedCompleted)) || read(
          maybeStat(originalCompleted) ? originalCompleted : savedCompleted,
          8192
        ).toString("base64") !== completed.base64)
          return fail("NATIVE_FINALIZE_COMPLETED_ORIGINAL");
        checkLive();
      },
      live: checkLive,
      mkdir(directory) {
        if (![ledger, disposalRoot].includes(directory))
          return fail("NATIVE_FINALIZE_PATH");
        mkdirNew(directory);
      },
      write(file, bytes, exclusive, prior) {
        if (![ledger + "/snapshot.json", ledger + "/state.json"].includes(file))
          return fail("NATIVE_FINALIZE_PATH");
        write(
          file,
          bytes,
          exclusive,
          prior,
          384,
          MAX_INSTALLATION_MANIFEST_BYTES * 6 + 131072
        );
      },
      move(from, to, expected) {
        requireMutation();
        if (!(from === previous && to === payloadRoot || inside4(payloadRoot, from) && to === disposalRoot + "/entry"))
          return fail("NATIVE_FINALIZE_PATH");
        const source2 = pin(import_node_path6.default.posix.dirname(from)), target = pin(import_node_path6.default.posix.dirname(to)), sourceName = import_node_path6.default.posix.basename(from), targetName = import_node_path6.default.posix.basename(to), sourceFile = fdPath(source2.fd) + "/" + sourceName, targetFile = fdPath(target.fd) + "/" + targetName;
        if (!match(stat(sourceFile), expected) || maybeStat(targetFile))
          return fail("NATIVE_FINALIZE_CHANGED");
        source2.check();
        target.check();
        checkLive();
        call(
          "finalize-move-issued",
          () => ops.moveNoReplace(source2.fd, sourceName, target.fd, targetName),
          () => state.allocations.add(to)
        );
        if (maybeStat(sourceFile) || !match(stat(targetFile), expected))
          return fail("NATIVE_FINALIZE_MOVED_FOREIGN");
        const links = expected.kind === "directory" ? [
          { path: import_node_path6.default.posix.dirname(from), delta: -1 },
          { path: import_node_path6.default.posix.dirname(to), delta: 1 }
        ] : [];
        source2.acknowledgeDirectoryLinks(links);
        target.acknowledgeDirectoryLinks(links);
        call("parent-sync", () => fs2.fsyncSync(source2.fd));
        call("parent-sync", () => fs2.fsyncSync(target.fd));
        source2.finish();
        target.finish();
        if (expected.kind === "file" && fileHash(to, expected.bytes) !== expected.sha256)
          return fail("NATIVE_FINALIZE_MOVED_FOREIGN");
      },
      remove(file, expected) {
        if (file !== disposalRoot + "/entry" || !ops.unlinkOwned)
          return fail("NATIVE_FINALIZE_PATH");
        const parent = pin(disposalRoot), anchored = fdPath(parent.fd) + "/entry";
        if ((fstat(parent.fd).mode & 4095) !== 448 || !match(stat(anchored), expected))
          return fail("NATIVE_FINALIZE_DISPOSAL");
        parent.check();
        checkLive();
        call(
          "finalize-unlink-issued",
          () => ops.unlinkOwned(parent.fd, "entry", expected.kind, {
            dev: expected.dev,
            ino: expected.ino
          })
        );
        if (maybeStat(anchored)) return fail("NATIVE_FINALIZE_UNLINK_ACK");
        parent.acknowledgeDirectoryLinks(
          expected.kind === "directory" ? [{ path: disposalRoot, delta: -1 }] : []
        );
        call("parent-sync", () => fs2.fsyncSync(parent.fd));
        parent.finish();
      }
    });
  };
  const publishRetainedSeal = async (completed, guardSeal, live, interruption = null) => {
    const snapshot = completed.snapshot, transactionId = snapshot.configuration.transactionId, ledger = work + "-finalize-" + transactionId, intentFile = ledger + "/seal-intent.json", stageFile = ledger + "/confirmed-journal.json", retiredFile = ledger + "/unconfirmed-journal.json", currentFile = work + "/journal.json", original = snapshot.initial.history.journalOriginal, confirmedBytes = Buffer.from(
      JSON.stringify({ ...snapshot.initial.journal, phase: "candidate-confirmed" })
    ), reader = cleanupController(transactionId);
    if (confirmedBytes.length > 8192) return fail("NATIVE_FINALIZE_SEAL_BOUND");
    const matches2 = (value, wanted) => !value.isSymbolicLink() && value.isFile() && value.nlink === 1 && value.dev === wanted.dev && value.ino === wanted.ino && value.uid === wanted.uid && value.mode === wanted.mode && value.size === wanted.bytes;
    let intentIssuedHere = false;
    if (interruption && maybeStat(intentFile))
      return fail("NATIVE_FINALIZE_INTERRUPTION_NOT_FRESH");
    if (!maybeStat(intentFile)) {
      await guardSeal();
      if (maybeStat(stageFile) || maybeStat(retiredFile) || read(currentFile, 8192).toString("base64") !== original.base64)
        return fail("NATIVE_FINALIZE_SEAL_UNISSUED");
      const before = stat(currentFile);
      regular2(before, 8192, true);
      const parent = pin(ledger);
      parent.check();
      live();
      const fd = open2(
        fdPath(parent.fd) + "/confirmed-journal.json",
        C.O_RDWR | C.O_CREAT | C.O_EXCL | C.O_NOFOLLOW | C.O_NONBLOCK,
        384
      ), staged = fstat(fd);
      regular2(staged, 8192, true);
      if (staged.size !== 0 || !sameInode(staged, stat(stageFile)))
        return fail("NATIVE_FINALIZE_STAGE_CREATE");
      call("file-sync", () => fs2.fsyncSync(fd));
      call("parent-sync", () => fs2.fsyncSync(parent.fd));
      close(fd);
      parent.finish();
      const intent = {
        schemaVersion: 1,
        root: plan.root,
        installationId: plan.installationId,
        transactionId,
        uid: plan.host.uid,
        snapshotSHA256: hash5(completed.rawSnapshot),
        original: {
          path: "journal.json",
          kind: "file",
          dev: before.dev,
          ino: before.ino,
          uid: before.uid,
          mode: before.mode,
          bytes: before.size,
          sha256: original.sha256
        },
        staged: {
          path: "confirmed-journal.json",
          kind: "file",
          dev: staged.dev,
          ino: staged.ino,
          uid: staged.uid,
          mode: staged.mode,
          bytes: confirmedBytes.length,
          sha256: hash5(confirmedBytes)
        }
      };
      checkedLinuxRetainedSealIntent(intent, snapshot, hash5(completed.rawSnapshot));
      live();
      write(intentFile, Buffer.from(JSON.stringify(intent)), true, void 0, 384, 8192);
      intentIssuedHere = true;
    }
    let stored = reader.stored();
    if (!stored.seal) return fail("NATIVE_FINALIZE_SEAL_INTENT_REQUIRED");
    await guardSeal();
    const intentParent = pin(ledger), intentPath = fdPath(intentParent.fd) + "/seal-intent.json", intentBefore = stat(intentPath);
    regular2(intentBefore, 8192, true);
    intentParent.check();
    const intentFD = open2(intentPath, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
    if (!sameInode(intentBefore, fstat(intentFD)) || hash5(read(intentFile, 8192)) !== stored.seal.intentSHA256)
      return fail("NATIVE_FINALIZE_SEAL_INTENT_CHANGED");
    live();
    call("file-sync", () => fs2.fsyncSync(intentFD));
    call("parent-sync", () => fs2.fsyncSync(intentParent.fd));
    if (!stable(intentBefore, fstat(intentFD)) || !sameInode(intentBefore, stat(intentPath)))
      return fail("NATIVE_FINALIZE_SEAL_INTENT_CHANGED");
    close(intentFD);
    intentParent.finish();
    if (interruption) {
      if (!intentIssuedHere || stored.seal.state !== "preparing")
        return fail("NATIVE_FINALIZE_INTERRUPTION_NOT_PREPARING");
      await guardSeal();
      readSealInterruption = () => {
        gate();
        live();
        const cleanup = reader.stored(), staged = stat(stageFile);
        regular2(staged, 8192, true);
        if (cleanup.seal?.state !== "preparing" || staged.size !== 0 || !matches2(staged, { ...cleanup.seal.intent.staged, bytes: 0 }))
          return fail("NATIVE_FINALIZE_INTERRUPTION_STAGE_CHANGED");
        const digest3 = fileHash(stageFile, 0), view = observe(copy3(fixed));
        if (!stable(staged, stat(stageFile)))
          return fail("NATIVE_FINALIZE_INTERRUPTION_STAGE_CHANGED");
        live();
        gate();
        return {
          view,
          cleanup,
          staged: { ...cleanup.seal.intent.staged, bytes: 0, sha256: digest3 },
          fileDescriptors: state.fds.size,
          directories: state.dirs.size,
          pending: state.pending
        };
      };
      try {
        return interruption.pause();
      } finally {
        readSealInterruption = null;
      }
    }
    if (stored.seal.state === "preparing") {
      await guardSeal();
      live();
      const wanted = stored.seal.intent.staged, before = stat(stageFile);
      if (!matches2(before, { ...wanted, bytes: before.size }) || before.size > confirmedBytes.length)
        return fail("NATIVE_FINALIZE_STAGE_CHANGED");
      const prior = read(stageFile, 8192);
      if (prior.length !== before.size || !prior.equals(confirmedBytes.subarray(0, prior.length)) || !stable(before, stat(stageFile)))
        return fail("NATIVE_FINALIZE_STAGE_CHANGED");
      live();
      write(stageFile, confirmedBytes, false, prior, 384, 8192, wanted);
      stored = reader.stored();
    }
    const moveIssued = async (fromDirectory, fromName, toDirectory, toName, wanted) => {
      await guardSeal();
      const source2 = pin(fromDirectory), target = pin(toDirectory), from = fdPath(source2.fd) + "/" + fromName, to = fdPath(target.fd) + "/" + toName;
      if (!matches2(stat(from), wanted) || maybeStat(to) || fileHash(fromDirectory + "/" + fromName, wanted.bytes) !== wanted.sha256)
        return fail("NATIVE_FINALIZE_SEAL_MOVE_CHANGED");
      source2.check();
      target.check();
      live();
      call(
        "finalize-seal-noreplace",
        () => ops.moveNoReplace(source2.fd, fromName, target.fd, toName),
        () => state.allocations.add(toDirectory + "/" + toName)
      );
      if (maybeStat(from) || !matches2(stat(to), wanted) || fileHash(toDirectory + "/" + toName, wanted.bytes) !== wanted.sha256)
        return fail("NATIVE_FINALIZE_SEAL_MOVE_ACK");
      call("parent-sync", () => fs2.fsyncSync(source2.fd));
      call("parent-sync", () => fs2.fsyncSync(target.fd));
      source2.finish();
      target.finish();
    };
    if (stored.seal?.state === "ready") {
      await guardSeal();
      const intent = stored.seal.intent, parent = pin(ledger);
      parent.check();
      const fd = open2(
        fdPath(parent.fd) + "/confirmed-journal.json",
        C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK
      );
      if (!matches2(fstat(fd), intent.staged) || !matches2(stat(stageFile), intent.staged))
        return fail("NATIVE_FINALIZE_STAGE_CHANGED");
      call("file-sync", () => fs2.fsyncSync(fd));
      call("parent-sync", () => fs2.fsyncSync(parent.fd));
      close(fd);
      parent.finish();
      if (fileHash(stageFile, confirmedBytes.length) !== hash5(confirmedBytes))
        return fail("NATIVE_FINALIZE_STAGE_CHANGED");
      await moveIssued(
        work,
        "journal.json",
        ledger,
        "unconfirmed-journal.json",
        intent.original
      );
      stored = reader.stored();
    }
    if (stored.seal?.state === "gap") {
      await moveIssued(
        ledger,
        "confirmed-journal.json",
        work,
        "journal.json",
        stored.seal.intent.staged
      );
      stored = reader.stored();
    }
    if (stored.seal?.state !== "published") return fail("NATIVE_FINALIZE_SEAL_INCOMPLETE");
    await guardSeal();
    return stored;
  };
  const effects = {
    kind: "native-unqualified",
    handoff(scope, expected) {
      return protect(async () => {
        requireMutation();
        const actual = await guard(copy3(scope), copy3(expected));
        const pending = actual.history?.lineage?.at(-1);
        if (!continuation || !actual.history?.journalOriginal || actual.history.completed && (!pending || pending.archived) || !actual.journal || !["candidate-active", "candidate-confirmed"].includes(actual.journal.phase) || actual.journal.previousSHA256 !== null && !pending && actual.journal.phase !== "candidate-confirmed" || !actual.root || actual.stage || actual.previous || actual.root.transactionId !== actual.journal.transactionId || actual.root.verifiedManifestSHA256 !== actual.journal.candidateSHA256 || actual.journal.transactionId === plan.transactionId)
          return fail("NATIVE_COMPLETED_HANDOFF");
        const parent = pin(work), source2 = fdPath(parent.fd) + "/journal.json", targetName = pending ? "retained-journal-" + actual.journal.transactionId + ".json" : "completed-journal.json", target = fdPath(parent.fd) + "/" + targetName, before = stat(source2);
        regular2(before, 8192, true);
        if (maybeStat(target) || read(work + "/journal.json", 8192).toString("base64") !== actual.history.journalOriginal.base64)
          return fail("NATIVE_COMPLETED_HANDOFF_CHANGED");
        parent.check();
        call(
          "completed-journal-noreplace",
          () => ops.moveNoReplace(parent.fd, "journal.json", parent.fd, targetName),
          () => state.allocations.add(work + "/" + targetName)
        );
        if (maybeStat(source2) || !sameInode(before, stat(target)) || read(work + "/" + targetName, 8192).toString("base64") !== actual.history.journalOriginal.base64)
          return fail("NATIVE_COMPLETED_HANDOFF_CHANGED");
        call("parent-sync", () => fs2.fsyncSync(parent.fd));
        parent.finish();
        return observe(copy3(scope));
      });
    },
    observe(scope, traceStartup = false) {
      return protect(() => observe(copy3(scope), traceStartup));
    },
    journal(scope, expected, next) {
      return protect(async () => {
        requireMutation();
        scope = copy3(scope);
        expected = copy3(expected);
        next = copy3(next);
        const nextBytes = Buffer.from(JSON.stringify(next));
        if (nextBytes.length > 8192) fail("NATIVE_JOURNAL_BOUND");
        const actual = await guard(scope, expected);
        checkedLinuxModelView(
          {
            ...copy3(actual),
            journal: next,
            ...actual.history ? {
              history: {
                ...copy3(actual.history),
                journalOriginal: {
                  base64: nextBytes.toString("base64"),
                  sha256: hash5(nextBytes)
                }
              }
            } : {}
          },
          plan
        );
        const previous = actual.journal;
        space(actual, previous === null && next.phase === "copying");
        const phases = {
          new: ["copying"],
          copying: ["prepared"],
          prepared: ["old-retained"],
          "old-retained": ["candidate-active"],
          "candidate-active": ["rollback-started"],
          "rollback-started": ["rollback-started", "candidate-retained"],
          "candidate-retained": ["rolled-back"]
        };
        const menuAdvance = previous?.menu && next.menu && previous.phase === next.phase;
        if (menuAdvance) {
          if (previous.phase !== "candidate-active") fail("NATIVE_MENU_PHASE");
          assertLinuxMenuAdvance(previous.menu, next.menu);
          assertLinuxMenuPhase(actual.menu, next.menu, plan);
        } else if (!phases[previous?.phase ?? "new"]?.includes(next.phase))
          fail("NATIVE_JOURNAL_PHASE");
        if (previous && !sameLinuxMenu(
          {
            ...previous,
            phase: next.phase,
            ...menuAdvance ? { menu: next.menu } : {}
          },
          next
        ))
          fail("NATIVE_JOURNAL_IDENTITY");
        if (!previous && (next.candidateSHA256 !== actual.source.verifiedManifestSHA256 || next.previousSHA256 !== (actual.root?.verifiedManifestSHA256 ?? null) || JSON.stringify(next.owner) !== JSON.stringify(plan.owner)))
          fail("NATIVE_JOURNAL_IDENTITY");
        if (plan.menu) {
          if (!next.menu || !actual.menu) fail("NATIVE_MENU_JOURNAL");
          if (previous === null) {
            const declared = prepareLinuxMenuJournal(
              plan,
              actual.root?.menu ?? null,
              actual.menu.current
            );
            if (!sameLinuxMenu(next.menu, declared) || actual.menu.candidate !== null || actual.menu.previous !== null)
              fail("NATIVE_MENU_JOURNAL_IDENTITY");
            const a = pin(import_node_path6.default.posix.dirname(menuPaths.current)), b = pin(import_node_path6.default.posix.dirname(work));
            const dev = fstat(a.fd).dev;
            if (dev !== fstat(b.fd).dev || actual.menu.current && actual.menu.current.identity.dev !== dev)
              fail("NATIVE_MENU_CROSS_DEVICE");
            a.finish();
            b.finish();
          } else if (!menuAdvance && !sameLinuxMenu(previous.menu, next.menu))
            fail("NATIVE_MENU_JOURNAL_IDENTITY");
        }
        if (completedRemoval && !previous && next.phase === "copying")
          completedRemoval.archiveCompleted();
        const existing = maybeStat(work);
        if (!existing) mkdirNew(work);
        else plainDirectory(existing, work, true);
        write(
          work + "/journal.json",
          nextBytes,
          previous === null,
          previous ? actual.history?.journalOriginal ? Buffer.from(actual.history.journalOriginal.base64, "base64") : Buffer.from(JSON.stringify(previous)) : void 0
        );
        return observe(scope);
      });
    },
    stage(scope, expected, payloadInput) {
      return protect(async () => {
        requireMutation();
        scope = copy3(scope);
        expected = copy3(expected);
        const wanted = copy3(payloadInput), actual = await guard(scope, expected);
        const payload2 = {
          manifest: actual.source.manifest,
          verifiedManifestSHA256: actual.source.verifiedManifestSHA256,
          installationId: plan.installationId,
          transactionId: plan.transactionId,
          root: plan.root,
          profile: import_node_path6.default.posix.join(
            plan.host.appData,
            "DiagnosticHub",
            "profiles",
            plan.installationId
          ),
          ...actual.journal?.menu?.after ? { menu: copy3(actual.journal.menu.after) } : {}
        };
        if (actual.stage || actual.journal?.phase !== "copying" || JSON.stringify(payload2) !== JSON.stringify(wanted))
          fail("NATIVE_STAGE_IDENTITY");
        const ownerBytes = Buffer.from(
          JSON.stringify({
            schemaVersion: 1,
            product: INSTALLATION_PRODUCT,
            installationId: plan.installationId,
            transactionId: plan.transactionId,
            root: plan.root,
            options: {
              startMenu: Boolean(payload2.menu),
              desktop: false,
              launch: false
            },
            integrations: payload2.menu ? [copy3(payload2.menu)] : []
          })
        );
        if (ownerBytes.length > 8192) fail("NATIVE_OWNERSHIP_BOUND");
        mkdirNew(fixed.stage);
        const created = /* @__PURE__ */ new Set([fixed.stage]);
        for (const file of payload2.manifest.files) {
          if (file.kind !== "file") throw Error("NATIVE_LAYOUT");
          let current = fixed.stage;
          for (const part of file.path.split("/").slice(0, -1)) {
            current += "/" + part;
            if (!created.has(current)) {
              mkdirNew(current);
              created.add(current);
            }
          }
          copyFile2(
            import_node_path6.default.posix.join(fixed.source, file.path),
            import_node_path6.default.posix.join(fixed.stage, file.path),
            file.bytes,
            file.sha256
          );
        }
        const release = Buffer.from(JSON.stringify(payload2.manifest));
        write(fixed.stage + "/" + INSTALLATION_MANIFEST, release, true);
        write(
          fixed.stage + "/" + INSTALLATION_RECORD,
          Buffer.from(
            JSON.stringify({
              schemaVersion: 1,
              product: INSTALLATION_PRODUCT,
              installationId: plan.installationId,
              manifestSHA256: hash5(release),
              profile: "dedicated"
            })
          ),
          true
        );
        write(fixed.stage + "/" + SETUP_OWNER, ownerBytes, true);
        return observe(scope);
      });
    },
    move(scope, expected, from, to) {
      return protect(async () => {
        requireMutation();
        scope = copy3(scope);
        expected = copy3(expected);
        const actual = await guard(scope, expected);
        if (!["root:previous", "stage:root", "root:stage", "previous:root"].includes(
          from + ":" + to
        ) || !actual[from] || actual[to])
          fail("NATIVE_MOVE_OWNERSHIP");
        const sourceDirectory = pin(import_node_path6.default.posix.dirname(fixed[from])), targetDirectory = pin(import_node_path6.default.posix.dirname(fixed[to]));
        const sourceName = import_node_path6.default.posix.basename(fixed[from]), targetName = import_node_path6.default.posix.basename(fixed[to]), sourceFile = fdPath(sourceDirectory.fd) + "/" + sourceName, targetFile = fdPath(targetDirectory.fd) + "/" + targetName;
        const before = stat(sourceFile);
        plainDirectory(before, fixed[from], true);
        if (maybeStat(targetFile)) fail("NATIVE_MOVE_TARGET_EXISTS");
        sourceDirectory.check();
        targetDirectory.check();
        call(
          "move-noreplace",
          () => ops.moveNoReplace(
            sourceDirectory.fd,
            sourceName,
            targetDirectory.fd,
            targetName
          ),
          () => state.allocations.add(fixed[to])
        );
        if (maybeStat(sourceFile) || !sameInode(before, stat(targetFile)))
          fail("NATIVE_MOVE_CHANGED");
        const links = [
          { path: import_node_path6.default.posix.dirname(fixed[from]), delta: -1 },
          { path: import_node_path6.default.posix.dirname(fixed[to]), delta: 1 }
        ];
        sourceDirectory.acknowledgeDirectoryLinks(links);
        targetDirectory.acknowledgeDirectoryLinks(links);
        call("parent-sync", () => fs2.fsyncSync(sourceDirectory.fd));
        call("parent-sync", () => fs2.fsyncSync(targetDirectory.fd));
        sourceDirectory.finish();
        targetDirectory.finish();
        return observe(scope);
      });
    },
    menuStage(scope, expected, recordInput, textInput) {
      return protect(async () => {
        requireMutation();
        if (!plan.menu || !menuPaths) fail("NATIVE_MENU_UNAVAILABLE");
        scope = copy3(scope);
        expected = copy3(expected);
        const record2 = checkedLinuxMenuRecord(copy3(recordInput), plan), text = textInput;
        const actual = await guard(scope, expected), journal = actual.journal?.menu;
        const desired = desiredLinuxMenu(plan);
        if (actual.journal?.phase !== "candidate-active" || !journal || journal.phase !== "pending" || !["create", "replace"].includes(journal.action) || actual.menu.candidate !== null || !sameLinuxMenu(record2, desired.record) || !sameLinuxMenu(journal.after, record2) || typeof text !== "string" || text !== desired.text || Buffer.byteLength(text) !== record2.bytes || hash5(text) !== record2.sha256)
          fail("NATIVE_MENU_STAGE");
        write(menuPaths.candidate, Buffer.from(text), true);
        return observe(scope);
      });
    },
    menuMove(scope, expected, from, to) {
      return protect(async () => {
        requireMutation();
        if (!plan.menu || !menuPaths || !["current", "candidate", "previous"].includes(from) || !["current", "candidate", "previous"].includes(to))
          fail("NATIVE_MENU_UNAVAILABLE");
        scope = copy3(scope);
        expected = copy3(expected);
        const actual = await guard(scope, expected), journal = actual.journal?.menu;
        if (actual.journal?.phase !== "candidate-active" || !journal || !actual.menu)
          fail("NATIVE_MENU_PHASE");
        const pair = from + ":" + to;
        const permitted = pair === "current:previous" && (journal.action === "replace" && journal.phase === "staged" || journal.action === "deselect" && journal.phase === "pending") || pair === "candidate:current" && (journal.action === "create" && journal.phase === "staged" || journal.action === "replace" && journal.phase === "retained") || pair === "current:candidate" && ["create", "replace"].includes(journal.action) && journal.phase === "rollback-pending" || pair === "previous:current" && ["replace", "deselect"].includes(journal.action) && journal.phase === "rollback-candidate-retained";
        if (!permitted || actual.menu[from] === null || actual.menu[to] !== null)
          fail("NATIVE_MENU_MOVE");
        const held = actual.menu[from];
        const sourceParent = pin(import_node_path6.default.posix.dirname(menuPaths[from])), targetParent = pin(import_node_path6.default.posix.dirname(menuPaths[to]));
        const sourceName = import_node_path6.default.posix.basename(menuPaths[from]), targetName = import_node_path6.default.posix.basename(menuPaths[to]);
        const sourceFile = fdPath(sourceParent.fd) + "/" + sourceName, targetFile = fdPath(targetParent.fd) + "/" + targetName;
        const before = stat(sourceFile);
        regular2(before, 8192, false);
        if (!sameLinuxMenu(id(before), held.identity) || before.size !== held.bytes || fileHash(menuPaths[from], held.bytes) !== held.sha256 || maybeStat(targetFile) !== null || fstat(sourceParent.fd).dev !== fstat(targetParent.fd).dev)
          fail("NATIVE_MENU_MOVE_IDENTITY");
        sourceParent.check();
        targetParent.check();
        if (!stable(before, stat(sourceFile))) fail("NATIVE_MENU_CHANGED");
        call(
          "menu-move-noreplace",
          () => ops.moveNoReplace(
            sourceParent.fd,
            sourceName,
            targetParent.fd,
            targetName
          ),
          () => state.allocations.add(menuPaths[to])
        );
        if (maybeStat(sourceFile) !== null || !sameInode(before, stat(targetFile)) || fileHash(menuPaths[to], held.bytes) !== held.sha256)
          fail("NATIVE_MENU_MOVE_READBACK");
        call("parent-sync", () => fs2.fsyncSync(sourceParent.fd));
        call("parent-sync", () => fs2.fsyncSync(targetParent.fd));
        sourceParent.finish();
        targetParent.finish();
        return observe(scope);
      });
    }
  };
  let completedRemoval = null;
  const backend = {
    selectMenu(selected2) {
      if (!continuation || !plan.menu || attempted || lease || state.failed || typeof selected2 !== "boolean")
        return fail("NATIVE_MENU_SELECTION");
      plan = checkedLinuxModelConfiguration({ ...plan, menu: { ...plan.menu, selected: selected2 } });
    },
    /** This only derives operation IDs from actual bounded originals, once.
     * Every later prompt/transaction still compares a fresh complete view. */
    prepare: () => protect(async () => {
      if (!preparing) return fail("NATIVE_PREPARATION_ALREADY_CONSUMED");
      preparing = false;
      procOwner();
      if (plan.action !== "uninstall-current" && maybeStat(work + "-uninstall")) {
        if (plan.action !== "install" || plan.menu || maybeStat(plan.root) || maybeStat(work))
          return fail("NATIVE_REMOVAL_PENDING_OR_RETAINED");
        completedRemoval = backend.initialUninstall();
        completedRemoval.completed();
      }
      let installationId = plan.installationId;
      const destination = maybeStat(plan.root);
      if (destination) plainDirectory(destination, plan.root, true);
      const recordPath = plan.root + "/" + INSTALLATION_RECORD;
      const hasRecord = Boolean(maybeStat(recordPath));
      if (hasRecord)
        installationId = validateInstallationRecord(json(recordPath)).installationId;
      if (hasRecord && !plan.menu) {
        const owner2 = json(plan.root + "/" + SETUP_OWNER);
        if (Array.isArray(owner2.integrations) && owner2.integrations.length === 1) {
          if (!menuDataHome) return fail("NATIVE_MENU_REVIEW_REQUIRED");
          plan = checkedLinuxModelConfiguration({
            ...plan,
            installationId,
            menu: { dataHome: menuDataHome, selected: true }
          });
        }
      }
      let transactionId = plan.transactionId;
      const maintenance = maybeStat(work);
      if (maintenance) plainDirectory(maintenance, work, true);
      if (maybeStat(work + "/journal.json")) {
        const journal = json(work + "/journal.json");
        if (!hasRecord) installationId = journal.installationId;
        if (journal.root !== plan.root || journal.uid !== plan.host.uid || journal.installationId !== installationId || typeof journal.transactionId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
          journal.transactionId
        ))
          return fail("NATIVE_PREPARATION_JOURNAL");
        const confirmedContinuation = journal.phase === "candidate-confirmed" && !plan.menu && !maybeStat(work + "/completed-journal.json");
        if (!["install", "repair", "update"].includes(plan.action) || !confirmedContinuation && (journal.phase !== "candidate-active" || (journal.previousSHA256 === null ? Boolean(maybeStat(work + "/completed-journal.json")) : Boolean(plan.menu) || !maybeStat(work + "/completed-journal.json"))))
          transactionId = journal.transactionId;
      } else if (continuation && maybeStat(work + "/completed-journal.json")) {
        const journal = json(work + "/completed-journal.json");
        if (!hasRecord) return fail("NATIVE_COMPLETED_RECOVERY_ROOT");
        if (journal.installationId !== installationId)
          return fail("NATIVE_COMPLETED_RECOVERY_ID");
        if (["launch", "finalize"].includes(plan.action))
          transactionId = journal.transactionId;
      } else if (plan.action === "finalize" && hasRecord && !plan.menu) {
        const owner2 = json(plan.root + "/" + SETUP_OWNER);
        if (owner2.root !== plan.root || owner2.installationId !== installationId || typeof owner2.transactionId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
          owner2.transactionId
        ) || !maybeStat(work + "-finalize-" + owner2.transactionId + "/seal-intent.json"))
          return fail("NATIVE_FINALIZE_GAP_BINDING");
        transactionId = owner2.transactionId;
      }
      plan = checkedLinuxModelConfiguration({ ...plan, installationId, transactionId });
      fixed.stage = work + "/stage-" + transactionId;
      fixed.previous = work + "/previous-" + transactionId;
      menuPaths = plan.menu ? linuxMenuPaths(plan, work) : null;
      return {
        configuration: copy3(plan),
        scope: copy3(fixed),
        view: observe(copy3(fixed))
      };
    }),
    kernel: {
      acquire: (wanted) => protect(() => kernel.acquire(wanted)),
      current: (handle) => protect(() => kernel.current(handle)),
      release: (handle, expected) => protect(() => kernel.release(handle, expected))
    },
    effects,
    scope: copy3(fixed),
    /** Keep the launch barrier stable when Electron initializes its standard cache. */
    prepareLaunchCache: (scope) => protect(async () => {
      scopeCheck(scope);
      if (!lease || plan.action !== "launch" && plan.action !== "finalize")
        return fail("NATIVE_CACHE_SELECTION");
      await kernel.current(lease.handle);
      const cache = import_node_path6.default.posix.join(plan.host.home, ".cache");
      if (maybeStat(cache)) return;
      mkdirNew(cache);
    }),
    /** Explicit Finalize owner calls this after its live private-channel confirmation. */
    finalizeInitial: (scope, expected, beforeCommit) => protect(async () => {
      if (plan.action !== "finalize" || !lease || !ops.moveNoReplace || state.finalizeSubmitted || typeof beforeCommit !== "function")
        return fail("NATIVE_FINALIZE_SELECTION");
      state.finalizeSubmitted = true;
      scope = copy3(scope);
      expected = copy3(expected);
      await kernel.current(lease.handle);
      scopeCheck(scope);
      const actual = observe(copy3(scope));
      if (actual.activity.root !== "active" || actual.activity.stage !== "inactive" || actual.activity.previous !== "inactive")
        return fail("NATIVE_FINALIZE_ACTIVITY");
      const normalized = {
        ...copy3(actual),
        activity: {
          root: "inactive",
          stage: "inactive",
          previous: "inactive"
        }
      };
      checkedLinuxModelView(normalized, plan);
      assertLinuxInitialFinalizePreimages(normalized, plan);
      if (linuxModelReviewSHA256(normalized) !== linuxModelReviewSHA256(expected) || !actual.journal || !actual.history?.journalOriginal)
        return fail("NATIVE_FINALIZE_CHANGED");
      const original = actual.history.journalOriginal, parent = pin(work), source2 = fdPath(parent.fd) + "/journal.json", target = fdPath(parent.fd) + "/completed-journal.json";
      const before = stat(source2);
      regular2(before, 8192, true);
      if (maybeStat(target) || read(work + "/journal.json", 8192).toString("base64") !== original.base64)
        return fail("NATIVE_FINALIZE_ORIGINAL");
      parent.check();
      beforeCommit();
      call(
        "initial-finalize-noreplace",
        () => ops.moveNoReplace(
          parent.fd,
          "journal.json",
          parent.fd,
          "completed-journal.json"
        ),
        () => state.allocations.add(work + "/completed-journal.json")
      );
      if (maybeStat(source2) || !sameInode(before, stat(target)) || read(work + "/completed-journal.json", 8192).toString("base64") !== original.base64)
        return fail("NATIVE_FINALIZE_ARCHIVE_CHANGED");
      call("parent-sync", () => fs2.fsyncSync(parent.fd));
      parent.finish();
      const returned = observe(copy3(scope));
      const wanted = {
        ...copy3(actual),
        journal: null,
        history: {
          journalOriginal: null,
          completed: { ...copy3(original), journal: copy3(actual.journal) }
        }
      };
      if (linuxModelReviewSHA256(returned) !== linuxModelReviewSHA256(wanted))
        return fail("NATIVE_FINALIZE_RETURN_CHANGED");
      return returned;
    }),
    /** Actual bounded no-menu predecessor cleanup; all originals survive outside the live payload. */
    finalizeRetained: (scope, expected, beforeCommit, observeOwner) => protect(async () => {
      if (plan.action !== "finalize" || !lease || !ops.moveNoReplace || !ops.unlinkOwned || state.finalizeSubmitted || typeof beforeCommit !== "function" || typeof observeOwner !== "function")
        return fail("NATIVE_FINALIZE_SELECTION");
      state.finalizeSubmitted = true;
      scope = copy3(scope);
      expected = copy3(expected);
      await kernel.current(lease.handle);
      scopeCheck(scope);
      const actual = observe(scope), normalized = {
        ...copy3(actual),
        activity: {
          root: "inactive",
          stage: "inactive",
          previous: "inactive"
        }
      };
      checkedLinuxModelView(normalized, plan);
      assertLinuxFinalizePreimages(normalized, plan);
      if (actual.activity.root !== "active" || actual.activity.stage !== "inactive" || actual.activity.previous !== "inactive" || linuxModelReviewSHA256(normalized) !== linuxModelReviewSHA256(expected))
        return fail("NATIVE_FINALIZE_CHANGED");
      retainedCleanup = cleanupController(plan.transactionId, beforeCommit, observeOwner);
      const review = await retainedCleanup.inspect();
      const completed = await retainedCleanup.run(review);
      if (!completed.progress || completed.progress.phase !== "complete")
        return fail("NATIVE_FINALIZE_INCOMPLETE");
      const snapshot = completed.snapshot, ledger = work + "-finalize-" + plan.transactionId, original = snapshot.initial.history.journalOriginal, baseline = snapshot.initial.history.completed, originalBytes = Buffer.from(original.base64, "base64"), savedCurrent = ledger + "/original-journal.json", savedCompleted = ledger + "/original-completed-journal.json";
      const sealGuard = async () => {
        await kernel.current(lease.handle);
        gate();
        await observeOwner();
        const fresh2 = observe(scope);
        if (fresh2.activity.root !== "active" || fresh2.activity.stage !== "inactive" || fresh2.activity.previous !== "inactive" || JSON.stringify(fresh2.root) !== JSON.stringify(snapshot.initial.root) || JSON.stringify(fresh2.source) !== JSON.stringify(expected.source) || fresh2.history?.cleanup?.snapshotSHA256 !== hash5(completed.rawSnapshot) || fresh2.history.cleanup.progress.phase !== "complete")
          return fail("NATIVE_FINALIZE_SEAL_CHANGED");
        beforeCommit();
      };
      await sealGuard();
      if (!maybeStat(savedCurrent))
        write(savedCurrent, originalBytes, true, void 0, 384, 8192);
      if (read(savedCurrent, 8192).toString("base64") !== original.base64)
        return fail("NATIVE_FINALIZE_SAVED_ORIGINAL");
      await sealGuard();
      const sourceName = "completed-journal.json", targetName = "original-completed-journal.json", currentBaseline = work + "/" + sourceName;
      if (maybeStat(currentBaseline)) {
        if (maybeStat(savedCompleted) || read(currentBaseline, 8192).toString("base64") !== baseline.base64)
          return fail("NATIVE_FINALIZE_BASELINE_CHANGED");
        const source2 = pin(work), target = pin(ledger), from = fdPath(source2.fd) + "/" + sourceName, to = fdPath(target.fd) + "/" + targetName, before = stat(from);
        regular2(before, 8192, true);
        source2.check();
        target.check();
        beforeCommit();
        call(
          "finalize-original-noreplace",
          () => ops.moveNoReplace(source2.fd, sourceName, target.fd, targetName),
          () => state.allocations.add(savedCompleted)
        );
        if (maybeStat(from) || !sameInode(before, stat(to)) || read(savedCompleted, 8192).toString("base64") !== baseline.base64)
          return fail("NATIVE_FINALIZE_BASELINE_ACK");
        call("parent-sync", () => fs2.fsyncSync(source2.fd));
        call("parent-sync", () => fs2.fsyncSync(target.fd));
        source2.finish();
        target.finish();
      } else if (read(savedCompleted, 8192).toString("base64") !== baseline.base64)
        return fail("NATIVE_FINALIZE_BASELINE_MISSING");
      await sealGuard();
      const publication = await publishRetainedSeal(
        completed,
        sealGuard,
        beforeCommit,
        sealInterruption
      );
      if (isLinuxSealInterruption(publication)) return publication;
      const returned = observe(scope);
      if (returned.journal?.phase !== "candidate-confirmed" || returned.previous || returned.history?.cleanup?.progress.phase !== "complete")
        return fail("NATIVE_FINALIZE_SEAL_ACK");
      return returned;
    }),
    /** Private source qualifier must validate a pause belongs to this exact backend. */
    sealInterruptionObservation(value) {
      if (!sealInterruption) return fail("NATIVE_FINALIZE_INTERRUPTION_UNSELECTED");
      return sealInterruption.observation(value);
    },
    /** Finish only a previously issued seal after explicit consent; no new app or UI claim. */
    recoverRetainedSeal: (scope, expected, beforeCommit) => protect(async () => {
      if (plan.action !== "finalize" || !lease || !ops.moveNoReplace || state.finalizeSubmitted || typeof beforeCommit !== "function")
        return fail("NATIVE_FINALIZE_RECOVERY_SELECTION");
      state.finalizeSubmitted = true;
      scope = copy3(scope);
      expected = copy3(expected);
      scopeCheck(scope);
      retainedCleanup = cleanupController(plan.transactionId);
      const completed = retainedCleanup.stored();
      if (!completed.seal || completed.seal.state === "published" || completed.progress?.phase !== "complete")
        return fail("NATIVE_FINALIZE_RECOVERY_UNISSUED");
      const guardRecovery = async () => {
        await kernel.current(lease.handle);
        gate();
        procOwner();
        const fresh2 = observe(scope);
        if (Object.values(fresh2.activity).some((value) => value !== "inactive") || JSON.stringify(fresh2.root) !== JSON.stringify(expected.root) || JSON.stringify(fresh2.source) !== JSON.stringify(expected.source) || fresh2.history?.cleanup?.snapshotSHA256 !== hash5(completed.rawSnapshot) || fresh2.history.cleanup.seal?.intentSHA256 !== completed.seal.intentSHA256)
          return fail("NATIVE_FINALIZE_RECOVERY_CHANGED");
        beforeCommit();
      };
      await guardRecovery();
      await publishRetainedSeal(completed, guardRecovery, beforeCommit);
      const returned = observe(scope);
      if (returned.journal?.phase !== "candidate-confirmed" || returned.history?.cleanup?.seal?.state !== "published")
        return fail("NATIVE_FINALIZE_RECOVERY_ACK");
      return returned;
    }),
    /** A distinct, concrete initial-only remover; ordinary install/rollback effects stay unchanged. */
    initialUninstall() {
      if (plan.menu || !["install", "uninstall-current"].includes(plan.action))
        return fail("NATIVE_UNINSTALL_SELECTION");
      let prepared;
      const removal = work + "-uninstall", payloadRoot = removal + "/payload", disposalRoot = removal + "/disposal";
      const match = (value, expected) => !value.isSymbolicLink() && value.dev === expected.dev && value.ino === expected.ino && value.uid === expected.uid && value.mode === expected.mode && (expected.kind === "file" ? value.isFile() && value.nlink === 1 && value.size === expected.bytes : value.isDirectory() && value.nlink > 0);
      return createLinuxInitialUninstall({
        configuration: () => copy3(plan),
        async initial() {
          if (!prepared) {
            prepared = backend.prepare();
            return prepared;
          }
          const first = await prepared;
          return { ...first, view: await effects.observe(copy3(first.scope)) };
        },
        kernel: backend.kernel,
        source: sourceObservation,
        activity,
        stat,
        maybe: maybeStat,
        names,
        read,
        hash: fileHash,
        mkdir(directory) {
          if (![removal, disposalRoot].includes(directory))
            return fail("NATIVE_UNINSTALL_PATH");
          mkdirNew(directory);
        },
        write(file, bytes, exclusive, prior) {
          if (![removal + "/snapshot.json", removal + "/state.json"].includes(file))
            return fail("NATIVE_UNINSTALL_PATH");
          write(
            file,
            bytes,
            exclusive,
            prior,
            384,
            MAX_INSTALLATION_MANIFEST_BYTES * 6 + 131072
          );
        },
        move(from, to, expected) {
          requireMutation();
          if (!(from === fixed.root && to === payloadRoot || from === work && to === removal + "/original-maintenance" || from === removal && to.startsWith(work + "-removed-") && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
            to.slice((work + "-removed-").length)
          ) || inside4(payloadRoot, from) && to === disposalRoot + "/entry"))
            return fail("NATIVE_UNINSTALL_PATH");
          const source2 = pin(import_node_path6.default.posix.dirname(from)), target = pin(import_node_path6.default.posix.dirname(to));
          const sourceName = import_node_path6.default.posix.basename(from), targetName = import_node_path6.default.posix.basename(to), sourceFile = fdPath(source2.fd) + "/" + sourceName, targetFile = fdPath(target.fd) + "/" + targetName;
          if (!match(stat(sourceFile), expected) || maybeStat(targetFile))
            return fail("NATIVE_UNINSTALL_CHANGED");
          source2.check();
          target.check();
          call(
            "uninstall-move-issued",
            () => ops.moveNoReplace(source2.fd, sourceName, target.fd, targetName),
            () => state.allocations.add(to)
          );
          if (maybeStat(sourceFile) || !match(stat(targetFile), expected))
            return fail("NATIVE_UNINSTALL_MOVED_FOREIGN");
          const links = expected.kind === "directory" ? [
            { path: import_node_path6.default.posix.dirname(from), delta: -1 },
            { path: import_node_path6.default.posix.dirname(to), delta: 1 }
          ] : [];
          source2.acknowledgeDirectoryLinks(links);
          target.acknowledgeDirectoryLinks(links);
          call("parent-sync", () => fs2.fsyncSync(source2.fd));
          call("parent-sync", () => fs2.fsyncSync(target.fd));
          source2.finish();
          target.finish();
          if (expected.kind === "file" && fileHash(to, expected.bytes) !== expected.sha256)
            return fail("NATIVE_UNINSTALL_MOVED_FOREIGN");
        },
        remove(file, expected) {
          if (file !== disposalRoot + "/entry" || !ops.unlinkOwned)
            return fail("NATIVE_UNINSTALL_PATH");
          const parent = pin(disposalRoot), anchored = fdPath(parent.fd) + "/entry";
          if ((fstat(parent.fd).mode & 4095) !== 448 || !match(stat(anchored), expected))
            return fail("NATIVE_UNINSTALL_DISPOSAL");
          parent.check();
          call(
            "unlink-issued",
            () => ops.unlinkOwned(parent.fd, "entry", expected.kind, {
              dev: expected.dev,
              ino: expected.ino
            })
          );
          if (maybeStat(anchored)) return fail("NATIVE_UNINSTALL_UNLINK_ACK");
          parent.acknowledgeDirectoryLinks(
            expected.kind === "directory" ? [{ path: disposalRoot, delta: -1 }] : []
          );
          call("parent-sync", () => fs2.fsyncSync(parent.fd));
          parent.finish();
        },
        available: () => Boolean(ops.moveNoReplace && ops.unlinkOwned),
        diagnostics: () => backend.diagnostics(),
        healthy: gate,
        knownRelease: () => state.releaseKnown,
        reserved() {
          gate();
          procOwner();
          if (!lease || !leaseIdentity || !lease.handle.listening || lease.handle.address() !== "\0" + fixed.key)
            return fail("NATIVE_RESERVATION_REQUIRED");
        }
      });
    },
    /** A live direct child's initial kernel identity only; not profile/window/loaded-code proof. */
    observeLaunchChild: (pid) => protect(async () => {
      if (!lease || !Number.isSafeInteger(pid) || pid <= 0 || pid === ops.pid)
        return fail("NATIVE_LAUNCH_CHILD");
      await kernel.current(lease.handle);
      const directory = "/proc/" + pid, before = stat(directory);
      if (before.uid !== plan.host.uid || !before.isDirectory() || before.isSymbolicLink())
        return fail("NATIVE_LAUNCH_CHILD");
      const sample = () => {
        const text = read(directory + "/stat", PROC_TEXT, false, true).toString("utf8");
        const identity4 = linuxProcIdentity(text, pid);
        if (text.slice(text.lastIndexOf(") ") + 2).trim().split(/\s+/)[1] !== String(ops.pid) || identity4.state === "Z" || identity4.state === "X")
          return fail("NATIVE_LAUNCH_CHILD");
        return identity4;
      };
      const first = sample(), executable = call("child-exe", () => fs2.readlinkSync(directory + "/exe")), last = sample();
      if (first.startTicks !== last.startTicks || !sameInode(before, stat(directory)) || executable !== import_node_path6.default.posix.join(fixed.root, "app/diagnostic-hub"))
        return fail("NATIVE_LAUNCH_CHILD");
      return { pid, uid: before.uid, startTicks: first.startTicks, executable };
    }),
    capabilities: {
      nativeQualified: false,
      directoryMoveNoReplace: ops.moveNoReplace !== null,
      productionDispatch: false
    },
    diagnostics: () => ({
      failed: state.failed,
      code: state.code,
      pending: state.pending,
      retainedFDs: state.fds.size,
      retainedDirs: state.dirs.size,
      retainedServers: state.servers.size,
      retainedSockets: state.sockets.size,
      retainedTimers: state.timers.size,
      allocations: state.allocations.size,
      lateEvents: state.lateEvents,
      primarySet: state.primarySet
    })
  };
  return backend;
}

// ../hub/electron/linux-native-host.ts
var artifact = "app/resources/diagnostic_hub_rename_noreplace.node";
var limit = 32 * 1024 * 1024;
var hash6 = (bytes) => (0, import_node_crypto7.createHash)("sha256").update(bytes).digest("hex");
var nativeLoad = process.dlopen.bind(process);
var uid = process.getuid?.bind(process);
var euid = process.geteuid?.bind(process);
var monotonic = performance.now.bind(performance);
var later = setTimeout;
var cancel = clearTimeout;
var fs = Object.freeze({
  constants: Object.freeze({ ...physicalFS.constants }),
  openSync: physicalFS.openSync.bind(physicalFS),
  fstatSync: physicalFS.fstatSync.bind(physicalFS),
  lstatSync: physicalFS.lstatSync.bind(physicalFS),
  readSync: physicalFS.readSync.bind(physicalFS),
  writeSync: physicalFS.writeSync.bind(physicalFS),
  closeSync: physicalFS.closeSync.bind(physicalFS),
  ftruncateSync: physicalFS.ftruncateSync.bind(physicalFS),
  fchmodSync: physicalFS.fchmodSync.bind(physicalFS),
  fsyncSync: physicalFS.fsyncSync.bind(physicalFS),
  mkdirSync: physicalFS.mkdirSync.bind(physicalFS),
  readlinkSync: physicalFS.readlinkSync.bind(physicalFS),
  realpathSync: physicalFS.realpathSync.bind(physicalFS),
  opendirSync: physicalFS.opendirSync.bind(physicalFS),
  statfsSync: physicalFS.statfsSync.bind(physicalFS)
});
var retained3 = /* @__PURE__ */ new Set();
var failures = /* @__PURE__ */ new WeakMap();
function normal(value) {
  return typeof value === "string" && value.length > 1 && value.length <= 4096 && value.startsWith("/") && import_node_path7.default.posix.normalize(value) === value && !/[\\\x00-\x1f\x7f]/.test(value);
}
function fields5(value, names) {
  if (!value || typeof value !== "object" || import_node_util3.types.isProxy(value) || Array.isArray(value))
    throw Error("ERR_DH_LINUX_HOST_INPUT");
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(value).length !== names.length || names.some((name2) => !descriptors[name2] || !Object.hasOwn(descriptors[name2], "value")))
    throw Error("ERR_DH_LINUX_HOST_INPUT");
  return Object.fromEntries(names.map((name2) => [name2, descriptors[name2].value]));
}
function manifestSnapshot(value) {
  const record2 = fields5(value, [
    "schemaVersion",
    "product",
    "layout",
    "platform",
    "arch",
    "version",
    "sourceCommit",
    "entryPoint",
    "files"
  ]);
  const source2 = record2.files;
  if (import_node_util3.types.isProxy(source2) || !Array.isArray(source2)) throw Error("ERR_DH_LINUX_HOST_INPUT");
  const length = Object.getOwnPropertyDescriptor(source2, "length")?.value;
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_INSTALLATION_FILES || Reflect.ownKeys(source2).length !== length + 1)
    throw Error("ERR_DH_LINUX_HOST_INPUT");
  const files = [];
  for (let i = 0; i < length; ++i) {
    const descriptor = Object.getOwnPropertyDescriptor(source2, String(i));
    if (!descriptor || !Object.hasOwn(descriptor, "value"))
      throw Error("ERR_DH_LINUX_HOST_INPUT");
    const item = descriptor.value;
    if (!item || typeof item !== "object" || import_node_util3.types.isProxy(item))
      throw Error("ERR_DH_LINUX_HOST_INPUT");
    const kind = Object.getOwnPropertyDescriptor(item, "kind");
    if (!kind || !Object.hasOwn(kind, "value")) throw Error("ERR_DH_LINUX_HOST_INPUT");
    files.push(
      fields5(
        item,
        kind.value === "file" ? ["kind", "path", "bytes", "sha256"] : ["kind", "path", "target"]
      )
    );
  }
  return validateInstallationManifest({ ...record2, files });
}
var same = (a, b) => a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode && a.nlink === b.nlink;
var stable2 = (a, b) => same(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
async function createLinuxNativeHost(sourceRoot, input) {
  if (!normal(sourceRoot) || process.platform !== "linux" || process.arch !== "x64" || !uid || !euid)
    throw Error("ERR_DH_LINUX_HOST_RUNTIME");
  const manifest2 = manifestSnapshot(input);
  if (manifest2.layout !== "linux-folder" || manifest2.platform !== "linux" || manifest2.arch !== "x64")
    throw Error("ERR_DH_LINUX_HOST_MANIFEST");
  const selected = manifest2.files.find((file) => file.path === artifact);
  if (!selected || selected.kind !== "file" || selected.bytes <= 0 || selected.bytes > limit)
    throw Error("ERR_DH_LINUX_HOST_ARTIFACT");
  const currentUID = uid(), currentEUID = euid(), pid = process.pid, executable = process.execPath;
  const napiVersion = Number(process.versions.napi);
  if (!Number.isSafeInteger(currentUID) || currentUID <= 0 || currentUID !== currentEUID || !Number.isSafeInteger(pid) || pid <= 0 || !normal(executable) || !Number.isSafeInteger(napiVersion) || napiVersion < 8)
    throw Error("ERR_DH_LINUX_HOST_RUNTIME");
  if (retained3.size >= 32) throw Error("ERR_DH_LINUX_HOST_OWNER_LIMIT");
  const state = {
    fds: /* @__PURE__ */ new Set(),
    module: null,
    original: null,
    loadAttempted: false,
    loaded: false,
    failed: false,
    firstFailureSet: false,
    firstFailure: void 0,
    stage: "pin"
  };
  retained3.add(state);
  const diagnostics = () => Object.freeze({
    stage: state.stage,
    failed: state.failed,
    loadAttempted: state.loadAttempted,
    loaded: state.loaded,
    retainedFDs: state.fds.size,
    retainedModule: state.module !== null,
    retainedOriginalBytes: state.original?.length ?? 0,
    firstFailureRetained: state.firstFailureSet
  });
  const custody = Object.freeze({ diagnostics });
  const C = fs.constants;
  const need = (yes, code) => {
    if (!yes) throw Error(code);
  };
  const open2 = (file, flags) => {
    const fd = fs.openSync(file, flags);
    state.fds.add(fd);
    return fd;
  };
  const close = (fd) => {
    fs.closeSync(fd);
    state.fds.delete(fd);
  };
  const read = (fd, maximum) => {
    const bytes = Buffer.alloc(maximum + 1);
    let used = 0;
    while (used < bytes.length) {
      const count2 = fs.readSync(fd, bytes, used, Math.min(65536, bytes.length - used), used);
      need(
        Number.isSafeInteger(count2) && count2 >= 0 && count2 <= Math.min(65536, bytes.length - used),
        "ERR_DH_LINUX_HOST_READ"
      );
      if (!count2) break;
      used += count2;
    }
    need(used <= maximum, "ERR_DH_LINUX_HOST_BOUND");
    return Buffer.from(bytes.subarray(0, used));
  };
  try {
    for (const name2 of ["O_NOFOLLOW", "O_NONBLOCK", "O_DIRECTORY"])
      need(Number.isInteger(C[name2]) && C[name2] !== 0, "ERR_DH_LINUX_HOST_FLAGS");
    const held = [];
    let logical = "/", parent = open2("/", C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW | C.O_NONBLOCK);
    const add = (fd2, filename2) => {
      const stat = fs.fstatSync(fd2);
      need(
        stat.isDirectory() && !stat.isSymbolicLink() && Number.isSafeInteger(stat.dev) && stat.dev >= 0 && Number.isSafeInteger(stat.ino) && stat.ino > 0 && (stat.uid === 0 || stat.uid === currentUID) && (stat.mode & 3602) === 0,
        "ERR_DH_LINUX_HOST_DIRECTORY"
      );
      held.push({ fd: fd2, logical: filename2, stat });
    };
    add(parent, logical);
    for (const part of (sourceRoot + "/app/resources").split("/").filter(Boolean)) {
      logical = import_node_path7.default.posix.join(logical, part);
      parent = open2(
        "/proc/self/fd/" + parent + "/" + part,
        C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW | C.O_NONBLOCK
      );
      add(parent, logical);
    }
    const checkParents = () => {
      for (const item of held)
        need(
          same(item.stat, fs.lstatSync(item.logical)) && fs.realpathSync("/proc/self/fd/" + item.fd) === item.logical,
          "ERR_DH_LINUX_HOST_PARENT_CHANGED"
        );
    };
    checkParents();
    const filename = sourceRoot + "/" + artifact;
    const fd = open2(
      "/proc/self/fd/" + parent + "/diagnostic_hub_rename_noreplace.node",
      C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK
    );
    const before = fs.fstatSync(fd);
    need(
      before.isFile() && !before.isSymbolicLink() && before.uid === currentUID && before.nlink === 1 && Number.isSafeInteger(before.dev) && before.dev >= 0 && Number.isSafeInteger(before.ino) && before.ino > 0 && (before.mode & 3602) === 0 && before.size === selected.bytes,
      "ERR_DH_LINUX_HOST_FILE"
    );
    need(
      fs.realpathSync("/proc/self/fd/" + fd) === filename && stable2(before, fs.lstatSync(filename)),
      "ERR_DH_LINUX_HOST_FILE_CHANGED"
    );
    state.stage = "hash";
    state.original = read(fd, selected.bytes);
    need(
      state.original.length === selected.bytes && hash6(state.original) === selected.sha256 && stable2(before, fs.fstatSync(fd)),
      "ERR_DH_LINUX_HOST_DIGEST"
    );
    state.stage = "identity";
    const proc = open2("/proc/self/stat", C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
    const identity4 = linuxProcIdentity(read(proc, 8192).toString("utf8"), pid);
    close(proc);
    need(
      identity4.state !== "Z" && identity4.state !== "X" && fs.readlinkSync("/proc/self/exe") === executable,
      "ERR_DH_LINUX_HOST_PROCESS"
    );
    const owner2 = Object.freeze({ pid, startTicks: identity4.startTicks, executable });
    state.stage = "load";
    checkParents();
    state.module = { exports: {} };
    state.loadAttempted = true;
    nativeLoad(
      state.module,
      "/proc/self/fd/" + fd,
      import_node_os.constants.dlopen.RTLD_NOW | import_node_os.constants.dlopen.RTLD_LOCAL
    );
    state.loaded = true;
    const moveNoReplace = checkedLinuxRenameBinding(state.module.exports, {
      platform: "linux",
      arch: "x64",
      napiVersion
    });
    const unlinkOwned = checkedLinuxUnlinkBinding(state.module.exports, {
      platform: "linux",
      arch: "x64",
      napiVersion
    });
    state.stage = "readback";
    checkParents();
    need(
      stable2(before, fs.fstatSync(fd)) && stable2(before, fs.lstatSync(filename)) && fs.realpathSync("/proc/self/fd/" + fd) === filename && hash6(read(fd, selected.bytes)) === selected.sha256,
      "ERR_DH_LINUX_HOST_POSTLOAD_CHANGED"
    );
    for (const item of held.reverse()) close(item.fd);
    const operations = Object.freeze({
      platform: "linux",
      arch: "x64",
      pid,
      executable,
      uid,
      euid,
      now: monotonic,
      uuid: import_node_crypto7.randomUUID,
      fs,
      server: () => (0, import_node_net2.createServer)({ pauseOnConnect: true, allowHalfOpen: false }),
      later: (callback, milliseconds) => later(callback, milliseconds),
      cancel,
      moveNoReplace,
      unlinkOwned
    });
    state.stage = "ready";
    return Object.freeze({ operations, owner: owner2, diagnostics });
  } catch (primary) {
    state.failed = true;
    if (!state.firstFailureSet) {
      state.firstFailureSet = true;
      state.firstFailure = primary;
    }
    const error = Error("ERR_DH_LINUX_NATIVE_HOST_RETAINED");
    failures.set(error, custody);
    throw error;
  }
}
function linuxNativeHostFailureCustody(error) {
  return error && (typeof error === "object" || typeof error === "function") ? failures.get(error) ?? null : null;
}

// ../hub/electron/linux-native-driver.ts
function refuse(code) {
  throw Error(code);
}
function data(object, name2) {
  const field2 = Object.getOwnPropertyDescriptor(object, name2);
  if (!field2 || !Object.hasOwn(field2, "value") || field2.get || field2.set)
    return refuse("ERR_DH_LINUX_DRIVER_HOST");
  return field2.value;
}
function method(object, name2) {
  const fn = data(object, name2);
  if (typeof fn !== "function") return refuse("ERR_DH_LINUX_DRIVER_HOST");
  return (...args) => Reflect.apply(fn, object, args);
}
function captureLinuxNativeHost(input) {
  try {
    const filesystem = data(input, "fs");
    const originalConstants = data(filesystem, "constants");
    const constants2 = /* @__PURE__ */ Object.create(null);
    for (const key of Reflect.ownKeys(originalConstants)) {
      const value = data(originalConstants, key);
      if (typeof key !== "string" || typeof value !== "number" || !Number.isInteger(value))
        return refuse("ERR_DH_LINUX_DRIVER_HOST");
      constants2[key] = value;
    }
    const fs2 = { constants: Object.freeze(constants2) };
    for (const name2 of [
      "openSync",
      "fstatSync",
      "lstatSync",
      "readSync",
      "writeSync",
      "closeSync",
      "ftruncateSync",
      "fchmodSync",
      "fsyncSync",
      "mkdirSync",
      "readlinkSync",
      "realpathSync",
      "opendirSync",
      "statfsSync"
    ])
      fs2[name2] = method(filesystem, name2);
    const host = { fs: Object.freeze(fs2) };
    for (const key of ["platform", "arch", "pid", "executable"]) host[key] = data(input, key);
    for (const key of ["uid", "euid", "now", "uuid", "server", "later", "cancel"])
      host[key] = method(input, key);
    host.moveNoReplace = data(input, "moveNoReplace") === null ? null : method(input, "moveNoReplace");
    const remove = Object.getOwnPropertyDescriptor(input, "unlinkOwned");
    host.unlinkOwned = !remove || Object.hasOwn(remove, "value") && remove.value === null ? null : method(input, "unlinkOwned");
    return Object.freeze(host);
  } catch {
    return refuse("ERR_DH_LINUX_DRIVER_HOST");
  }
}
function prepareLinuxNativeDriver(input, window, operations, actualOwner) {
  const selected = structuredClone(input), ops = captureLinuxNativeHost(operations);
  if (ops.pid !== actualOwner.pid || ops.executable !== actualOwner.executable)
    return refuse("ERR_DH_LINUX_DRIVER_RUNTIME");
  const configuration = checkedLinuxModelConfiguration({
    host: selected.host,
    root: selected.root,
    action: selected.action,
    transactionId: ops.uuid(),
    installationId: ops.uuid(),
    owner: { ...actualOwner },
    ...selected.menu ? { menu: { dataHome: selected.dataHome, selected: true } } : {}
  });
  const backend = createLinuxNativePreparationBackend(
    configuration,
    window,
    ops,
    selected.dataHome
  );
  let candidate;
  let prepared;
  let used = false;
  let transaction;
  const requirePrepared = () => {
    if (!prepared) return refuse("ERR_DH_LINUX_DRIVER_PREPARATION");
    return prepared;
  };
  return Object.freeze({
    async inspect() {
      if (!candidate) {
        candidate = backend.prepare();
        prepared = await candidate;
        if (selected.action !== "finalize" && prepared.view.history?.cleanup?.seal && prepared.view.history.cleanup.seal.state !== "published")
          return refuse("ERR_DH_LINUX_SEAL_RECOVERY_REQUIRED");
        if (selected.action === "finalize")
          assertLinuxFinalizePreimages(prepared.view, prepared.configuration);
        if (selected.action === "finalize" && (prepared.view.previous || prepared.view.history?.cleanup) && !ops.unlinkOwned)
          return refuse("ERR_DH_LINUX_FINALIZE_UNLINK_REQUIRED");
        return structuredClone(prepared.view);
      }
      await candidate;
      const view = await backend.effects.observe(structuredClone(requirePrepared().scope));
      if (selected.action !== "finalize" && view.history?.cleanup?.seal && view.history.cleanup.seal.state !== "published")
        return refuse("ERR_DH_LINUX_SEAL_RECOVERY_REQUIRED");
      if (selected.action === "finalize")
        assertLinuxFinalizePreimages(view, requirePrepared().configuration);
      if (selected.action === "finalize" && (view.previous || view.history?.cleanup) && !ops.unlinkOwned)
        return refuse("ERR_DH_LINUX_FINALIZE_UNLINK_REQUIRED");
      return view;
    },
    canRefuseKnownActiveRepair() {
      const captured = requirePrepared();
      const activity = captured.view.activity;
      const state = backend.diagnostics();
      return selected.action === "repair" && !selected.menu && activity.root === "active" && activity.stage === "inactive" && activity.previous === "inactive" && !used && !transaction && !state.failed && !state.primarySet && !state.pending && state.retainedFDs === 0 && state.retainedDirs === 0 && state.retainedServers === 0 && state.retainedSockets === 0 && state.retainedTimers === 0 && state.allocations === 0;
    },
    describe(view) {
      const captured = requirePrepared();
      checkedLinuxModelView(view, captured.configuration);
      return "Diagnostic Hub Linux setup\nOperation: " + selected.action + "\nApplication: " + selected.root + "\nCandidate version: " + view.source.manifest.version + "\nInstalled version: " + (view.root?.manifest.version ?? "none") + "\nSettings/reports: " + selected.host.appData + "/DiagnosticHub/profiles/" + captured.configuration.installationId + (selected.action === "finalize" ? view.history?.cleanup?.seal && view.history.cleanup.seal.state !== "published" ? "\nFinish interrupted update confirmation. The previous application copy is already removed. Settings, reports and recovery records are retained. No application launch or new boot observation is performed." : view.previous || view.history?.cleanup ? "\nConfirm the current no-menu app while it is ready, then remove only the previous application payload. Settings, reports and original recovery records are retained." : "\nConfirm this initial no-menu installation while its app is ready. Original records are retained; no previous payload exists." : "\nPrevious payloads are retained. No Finalize or removal is performed.");
    },
    menuSelected(view) {
      return Boolean(view.root?.menu);
    },
    plan(view, menu) {
      const captured = requirePrepared();
      if (typeof menu !== "boolean" || !captured.configuration.menu && menu)
        return refuse("ERR_DH_LINUX_DRIVER_MENU_REVIEW_REQUIRED");
      const plan = checkedLinuxModelPlan({
        ...captured.configuration,
        ...captured.configuration.menu ? { menu: { ...captured.configuration.menu, selected: menu } } : {},
        consent: true,
        review: structuredClone(view),
        reviewSHA256: linuxModelReviewSHA256(view)
      });
      return plan;
    },
    async run(plan) {
      if (used) return refuse("ERR_DH_LINUX_DRIVER_CONSUMED");
      used = true;
      const captured = requirePrepared();
      const expected = {
        ...plan,
        consent: void 0,
        review: void 0,
        reviewSHA256: void 0
      };
      const wanted = {
        ...captured.configuration,
        ...plan.menu ? { menu: { ...plan.menu } } : {},
        consent: void 0,
        review: void 0,
        reviewSHA256: void 0
      };
      if (JSON.stringify(expected) !== JSON.stringify(wanted))
        return refuse("ERR_DH_LINUX_DRIVER_SELECTION_CHANGED");
      if (plan.menu) backend.selectMenu(plan.menu.selected);
      transaction = createLinuxNativeTransaction(backend.kernel, backend.effects);
      return transaction.run(plan);
    },
    diagnostics: () => ({
      backend: backend.diagnostics(),
      transaction: transaction?.summary() ?? null
    })
  });
}
function prepareLinuxNativeUninstallDriver(input, window, operations, actualOwner) {
  const selected = structuredClone(input), ops = captureLinuxNativeHost(operations);
  if (ops.pid !== actualOwner.pid || ops.executable !== actualOwner.executable)
    return refuse("ERR_DH_LINUX_DRIVER_RUNTIME");
  const configuration = checkedLinuxModelConfiguration({
    host: selected.host,
    root: selected.root,
    action: "uninstall-current",
    transactionId: ops.uuid(),
    installationId: ops.uuid(),
    owner: { ...actualOwner }
  });
  return createLinuxNativePreparationBackend(configuration, window, ops).initialUninstall();
}

// ../hub/electron/linux-setup-readback.ts
var import_node_crypto8 = require("node:crypto");

// ../hub/electron/linux-setup-readiness.ts
var import_node_path8 = __toESM(require("node:path"));
var import_semver3 = __toESM(require_semver2());
var positive2 = (x) => Number.isSafeInteger(x) && x > 0;
var hash7 = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
var uuid3 = (x) => typeof x === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
var absolute2 = (x) => typeof x === "string" && x.length > 1 && x.length <= 240 && x.startsWith("/") && import_node_path8.default.posix.normalize(x) === x && !/[\\\x00-\x1f\x7f]/.test(x);
function fields6(x, keys) {
  if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).length !== keys.length || Object.keys(x).some((k) => !keys.includes(k)))
    throw Error("LINUX_READINESS_GRAMMAR");
}
function wireFields(value, keys) {
  fields6(value, keys);
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null || Reflect.ownKeys(value).length !== keys.length || keys.some((key) => {
    const d = Object.getOwnPropertyDescriptor(value, key);
    return !Object.hasOwn(d, "value") || Boolean(d.get || d.set);
  }))
    throw Error("LINUX_READINESS_WIRE");
}
function checkedLinuxSetupReadiness(input) {
  wireFields(input, [
    "schemaVersion",
    "source",
    "root",
    "installationId",
    "transactionId",
    "manifestSHA256",
    "version",
    "process",
    "profile",
    "window",
    "observedAtMs",
    "payloadIntegrity",
    "independentProcessObservation",
    "independentWindowObservation",
    "descendantRetirement",
    "finalizationAuthority"
  ]);
  wireFields(input.process, ["pid", "uid", "executable", "creationTimeMs"]);
  wireFields(input.profile, ["path", "lockOwned"]);
  wireFields(input.window, [
    "electronId",
    "nativeHandleHex",
    "visible",
    "minimized",
    "mainFrameReady"
  ]);
  if (input.schemaVersion !== 1 || input.source !== "linux-main-self-observation" || !absolute2(input.root) || !absolute2(input.profile.path) || !uuid3(input.installationId) || !uuid3(input.transactionId) || !hash7(input.manifestSHA256) || typeof input.version !== "string" || (0, import_semver3.valid)(input.version) !== input.version || !positive2(input.process.pid) || !positive2(input.process.uid) || input.process.executable !== import_node_path8.default.posix.join(input.root, "app/diagnostic-hub") || typeof input.process.creationTimeMs !== "number" || !Number.isFinite(input.process.creationTimeMs) || input.process.creationTimeMs <= 0 || input.process.creationTimeMs > Number.MAX_SAFE_INTEGER || input.profile.path === input.root || input.profile.path.startsWith(input.root + "/") || input.root.startsWith(input.profile.path + "/") || input.profile.lockOwned !== true || !positive2(input.window.electronId) || typeof input.window.nativeHandleHex !== "string" || !/^(?:[0-9a-f]{8}|[0-9a-f]{16})$/.test(input.window.nativeHandleHex) || !/[1-9a-f]/.test(input.window.nativeHandleHex) || input.window.visible !== true || input.window.minimized !== false || input.window.mainFrameReady !== true || !positive2(input.observedAtMs) || input.process.creationTimeMs > input.observedAtMs || input.payloadIntegrity !== "not-checked" || input.independentProcessObservation !== false || input.independentWindowObservation !== false || input.descendantRetirement !== false || input.finalizationAuthority !== false)
    throw Error("LINUX_READINESS_WIRE");
  const bytes = JSON.stringify(input);
  if (Buffer.byteLength(bytes) > 8192) throw Error("LINUX_READINESS_BOUND");
  return JSON.parse(bytes);
}

// ../hub/electron/linux-setup-readback.ts
var clone4 = (x) => JSON.parse(JSON.stringify(x));
var own = (x, keys) => Boolean(
  x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === keys.length && Object.keys(x).every((k) => keys.includes(k))
);
var nonce = (x) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x) && /[1-9a-f]/.test(x);
var tick = (x) => typeof x === "string" && /^[1-9][0-9]{0,19}$/.test(x);
var positive3 = (x) => Number.isSafeInteger(x) && x > 0;
var fresh = (then, now) => positive3(then) && positive3(now) && now >= then && now - then < 2e3;
function matches(r, b, pid) {
  return r.root === b.root && r.installationId === b.installationId && r.transactionId === b.transactionId && r.manifestSHA256 === b.manifestSHA256 && r.version === b.version && r.profile.path === b.profile && r.process.executable === b.executable && r.process.uid === b.uid && r.process.pid === pid;
}
function channel(port, frames, onFailure) {
  let primarySet = false, primary;
  const remember = (value) => {
    if (!primarySet) {
      primarySet = true;
      primary = value;
    }
  };
  let failed = false, code = "UNSTARTED", buffer = Buffer.alloc(0), bytes = 0, count2 = 0, writes = 0;
  let readEnd = false, finish = false, close = false, endAck = false, endSubmitted = false, closed = false;
  let receive = (value) => {
  }, onClosed = () => {
  }, onEOF = () => {
  };
  let resolveClose = () => {
  };
  const closeTask = new Promise((r) => {
    resolveClose = r;
  });
  const fail = (reason) => {
    if (failed) return;
    failed = true;
    code = reason;
    resolveClose(false);
    onFailure();
  };
  const check = () => {
    if (!failed && !closed && readEnd && finish && close && endAck && writes === 0) {
      closed = true;
      code = "CHANNEL_CLOSED";
      resolveClose(true);
      onClosed();
    }
  };
  const callOn = port.on, callWrite = port.write, callEnd = port.end;
  const write = (value, ack) => {
    if (failed) return;
    let raw;
    try {
      raw = Buffer.from(JSON.stringify(value) + "\n");
      if (raw.length > 12288) throw Error();
    } catch {
      fail("FRAME_BOUND");
      return;
    }
    writes++;
    let callback = false, returned = false, accepted = false, error;
    const complete = () => {
      if (!returned || !callback) return;
      writes--;
      if (error !== void 0 && error !== null || !accepted) {
        if (error !== void 0 && error !== null) remember(error);
        fail("WRITE_UNCERTAIN");
        return;
      }
      if (!failed) ack();
      check();
    };
    try {
      accepted = Reflect.apply(callWrite, port, [
        raw,
        (e) => {
          if (callback) {
            fail("WRITE_CALLBACK_REUSED");
            return;
          }
          callback = true;
          error = e;
          complete();
        }
      ]) === true;
      returned = true;
      if (!accepted) fail("WRITE_UNCERTAIN");
      complete();
    } catch (error2) {
      remember(error2);
      fail("WRITE_UNCERTAIN");
    }
  };
  const end = () => {
    if (failed || endSubmitted) return;
    endSubmitted = true;
    try {
      Reflect.apply(callEnd, port, [
        (error) => {
          if (endAck) {
            fail("END_CALLBACK_REUSED");
            return;
          }
          if (error !== void 0 && error !== null) {
            remember(error);
            fail("END_UNCERTAIN");
            return;
          }
          endAck = true;
          check();
        }
      ]);
    } catch (error) {
      remember(error);
      fail("END_UNCERTAIN");
    }
  };
  try {
    if (typeof callOn !== "function" || typeof callWrite !== "function" || typeof callEnd !== "function")
      throw Error();
    Reflect.apply(callOn, port, [
      "error",
      (error) => {
        remember(error);
        fail("CHANNEL_ERROR");
      }
    ]);
    Reflect.apply(callOn, port, [
      "data",
      (chunk) => {
        if (failed) return;
        if (!Buffer.isBuffer(chunk) || readEnd || bytes + chunk.length > 32768 || buffer.length + chunk.length > 12288) {
          fail("FRAME_BOUND");
          return;
        }
        bytes += chunk.length;
        buffer = Buffer.concat([buffer, chunk]);
        for (; ; ) {
          const e = buffer.indexOf(10);
          if (e < 0) break;
          const raw = buffer.subarray(0, e);
          buffer = Buffer.from(buffer.subarray(e + 1));
          if (++count2 > frames || !raw.length) {
            fail("FRAME_COUNT");
            break;
          }
          try {
            const value = JSON.parse(raw.toString("utf8"));
            if (!value || typeof value !== "object" || Array.isArray(value) || !Buffer.from(JSON.stringify(value)).equals(raw))
              throw Error();
            receive(value);
          } catch (error) {
            remember(error);
            fail("FRAME_INVALID");
          }
          if (failed) break;
        }
      }
    ]);
    Reflect.apply(callOn, port, [
      "end",
      () => {
        if (readEnd || buffer.length) {
          fail("CHANNEL_EOF");
          return;
        }
        readEnd = true;
        onEOF();
        check();
      }
    ]);
    Reflect.apply(callOn, port, [
      "finish",
      () => {
        if (finish || !endSubmitted) {
          fail("CHANNEL_FINISH");
          return;
        }
        finish = true;
        check();
      }
    ]);
    Reflect.apply(callOn, port, [
      "close",
      (hadError) => {
        if (close || hadError !== void 0 && hadError !== false) {
          fail("CHANNEL_CLOSE");
          return;
        }
        close = true;
        if (!readEnd || !endSubmitted) fail("CHANNEL_CLOSE");
        check();
      }
    ]);
  } catch (error) {
    remember(error);
    fail("CHANNEL_ADMISSION");
  }
  return {
    write,
    end,
    fail,
    get failed() {
      return failed;
    },
    get closed() {
      return closed;
    },
    closeTask,
    failure: () => ({ primarySet, primary }),
    receive(fn) {
      receive = fn;
    },
    closedBy(fn) {
      onClosed = fn;
    },
    eof(fn) {
      onEOF = fn;
    },
    summary: () => ({
      failed,
      code,
      bytes,
      frames: count2,
      pendingWrites: writes,
      readEnd,
      writeFinished: finish,
      closeSeen: close,
      endAck,
      closed,
      retained: !closed
    })
  };
}
function createLinuxInstallerReadback(port, expected, clock = { now: Date.now, nonce: () => (0, import_node_crypto8.randomBytes)(32) }, onFailure = () => {
}, markReadback) {
  const binding = clone4(expected), now = clock.now.bind(clock), random = clock.nonce.bind(clock);
  let process2 = null, offerPid = null, challenge = null, sentAt = 0, ack = false, confirmed = false, replySeen = false;
  let record2 = null, resolve = () => {
  };
  const result = new Promise((r) => {
    resolve = r;
  });
  const wire = channel(port, 2, () => {
    resolve(false);
    onFailure();
  });
  const check = () => {
    if (wire.failed) return;
    if (record2 && ack) wire.end();
    if (record2 && ack && wire.closed) {
      if (!fresh(record2.observedAtMs, now())) {
        wire.fail("REPLY_STALE");
        return;
      }
      confirmed = true;
      resolve(true);
    }
  };
  const send = () => {
    if (wire.failed || !process2 || offerPid === null || challenge) return;
    if (offerPid !== process2.pid) {
      wire.fail("OFFER_PROCESS");
      return;
    }
    try {
      const bytes = random();
      if (!Buffer.isBuffer(bytes) || bytes.length !== 32) throw Error();
      challenge = bytes.toString("hex");
      sentAt = now();
      if (!nonce(challenge) || !positive3(sentAt)) throw Error();
      wire.write(
        {
          v: 1,
          kind: "challenge",
          nonce: challenge,
          sentAt,
          binding,
          pid: process2.pid,
          startTicks: process2.startTicks
        },
        () => {
          ack = true;
          check();
        }
      );
      markReadback?.("READBACK_CHALLENGE_QUEUED");
    } catch {
      wire.fail("CHALLENGE_UNCERTAIN");
    }
  };
  wire.receive((value) => {
    if (own(value, ["v", "kind", "pid"]) && value.v === 1 && value.kind === "offer" && positive3(value.pid) && offerPid === null && !challenge) {
      offerPid = value.pid;
      send();
      return;
    }
    if (!own(value, ["v", "kind", "nonce", "readiness"]) || value.v !== 1 || value.kind !== "reply" || !challenge || value.nonce !== challenge || !process2 || replySeen) {
      wire.fail("REPLY_INVALID");
      return;
    }
    replySeen = true;
    try {
      const candidate = checkedLinuxSetupReadiness(value.readiness);
      if (!matches(candidate, binding, process2.pid) || candidate.observedAtMs < sentAt || !fresh(candidate.observedAtMs, now()))
        throw Error();
      record2 = candidate;
      markReadback?.("READBACK_REPLY_VERIFIED");
      check();
    } catch {
      wire.fail("REPLY_INVALID");
    }
  });
  wire.eof(() => {
    if (!record2) wire.fail("EOF_BEFORE_REPLY");
  });
  wire.closedBy(check);
  return Object.freeze({
    admit(input) {
      if (process2 || wire.failed) {
        wire.fail("PROCESS_REUSED");
        return;
      }
      const p = clone4(input);
      if (!own(p, ["pid", "uid", "executable", "startTicks"]) || !positive3(p.pid) || p.uid !== binding.uid || p.executable !== binding.executable || !tick(p.startTicks)) {
        wire.fail("PROCESS_INVALID");
        return;
      }
      process2 = p;
      send();
    },
    wait: () => result,
    abort: () => wire.fail("OWNER_ABORTED"),
    joinClosure: async () => {
      if (!await wire.closeTask) throw Error("LINUX_READBACK_CUSTODY_RETAINED");
    },
    readiness: () => confirmed && !wire.failed && record2 && fresh(record2.observedAtMs, now()) ? clone4(record2) : null,
    summary: () => ({
      ...wire.summary(),
      channelBoundFreshReadback: confirmed && !wire.failed,
      nativeQualified: false,
      successorVerified: false,
      wholeGroupRetirement: false,
      finalizationAuthority: false
    })
  });
}
var quitSelections = /* @__PURE__ */ new WeakMap();
var intrinsicPromiseThen = Promise.prototype.then;
var bindingKeys = [
  "root",
  "installationId",
  "transactionId",
  "manifestSHA256",
  "version",
  "profile",
  "executable",
  "uid"
];
function quitBinding(input) {
  if (!input || typeof input !== "object" || Reflect.ownKeys(input).length !== bindingKeys.length)
    throw Error("LINUX_QUIT_BINDING");
  const value = {};
  for (const key of bindingKeys) {
    const item = Object.getOwnPropertyDescriptor(input, key);
    if (!item || !Object.hasOwn(item, "value") || item.get || item.set)
      throw Error("LINUX_QUIT_BINDING");
    value[key] = item.value;
  }
  if (!positive3(value.uid) || bindingKeys.filter((key) => key !== "uid").some(
    (key) => typeof value[key] !== "string" || !value[key].length || value[key].length > 4096
  ) || !/^[a-f0-9]{64}$/.test(value.manifestSHA256) || !value.root.startsWith("/") || value.executable !== value.root + "/app/diagnostic-hub" || !value.profile.startsWith("/"))
    throw Error("LINUX_QUIT_BINDING");
  return value;
}
function createLinuxOwnedQuitSelection(binding) {
  const selected = Object.freeze({});
  quitSelections.set(selected, quitBinding(binding));
  return selected;
}
function consumeLinuxOwnedQuitSelection(selection, binding) {
  if (selection === void 0) return false;
  const actual = quitSelections.get(selection);
  quitSelections.delete(selection);
  if (!actual || JSON.stringify(actual) !== JSON.stringify(quitBinding(binding)))
    throw Error("LINUX_QUIT_SELECTION");
  return true;
}
function createLinuxInstallerQuit(port, expected, clock = { now: Date.now, nonce: () => (0, import_node_crypto8.randomBytes)(32) }, onFailure = () => {
}) {
  const binding = quitBinding(expected), now = clock.now.bind(clock);
  let process2 = null, token = null, sentAt = 0, used = false, committed = false, accepted = false, idleEOF = false, record2 = null, ready = () => {
  }, finished = () => {
  };
  const readyTask = new Promise((resolve) => {
    ready = resolve;
  }), finishTask = new Promise((resolve) => {
    finished = resolve;
  });
  const wire = channel(port, 2, () => {
    ready(null);
    finished(false);
    onFailure();
  });
  wire.receive((value) => {
    if (own(value, ["v", "kind", "nonce", "readiness"]) && value.v === 1 && value.kind === "quit-ready" && token && value.nonce === token && process2 && !record2 && !committed) {
      try {
        const r = checkedLinuxSetupReadiness(value.readiness);
        if (!matches(r, binding, process2.pid) || r.observedAtMs < sentAt || !fresh(r.observedAtMs, now()))
          throw Error();
        record2 = r;
        ready(clone4(r));
      } catch {
        wire.fail("QUIT_READINESS");
      }
      return;
    }
    if (own(value, ["v", "kind", "nonce"]) && value.v === 1 && value.kind === "quit-accepted" && token && value.nonce === token && record2 && committed && !accepted && fresh(record2.observedAtMs, now())) {
      accepted = true;
      wire.end();
      return;
    }
    wire.fail("QUIT_REPLY");
  });
  wire.eof(() => {
    if (!used) {
      idleEOF = true;
      wire.end();
    } else if (!accepted) wire.fail("QUIT_EOF");
  });
  wire.closedBy(() => {
    if (accepted && record2 && fresh(record2.observedAtMs, now())) finished(true);
    else if (!idleEOF) wire.fail("QUIT_CLOSE");
  });
  return Object.freeze({
    prepare(input) {
      if (used || wire.failed || wire.closed || !own(input, ["pid", "uid", "executable", "startTicks"]) || !positive3(input.pid) || input.uid !== binding.uid || input.executable !== binding.executable || !tick(input.startTicks)) {
        wire.fail("QUIT_PROCESS");
        return readyTask;
      }
      used = true;
      process2 = clone4(input);
      try {
        const bytes = clock.nonce();
        if (!Buffer.isBuffer(bytes) || bytes.length !== 32) throw Error();
        token = bytes.toString("hex");
        sentAt = now();
        if (!nonce(token) || !positive3(sentAt)) throw Error();
        wire.write(
          {
            v: 1,
            kind: "prepare-quit",
            nonce: token,
            sentAt,
            binding,
            pid: process2.pid,
            startTicks: process2.startTicks
          },
          () => {
          }
        );
      } catch {
        wire.fail("QUIT_CHALLENGE");
      }
      return readyTask;
    },
    commit() {
      if (!record2 || !token || committed || wire.failed || !fresh(record2.observedAtMs, now())) {
        wire.fail("QUIT_COMMIT");
        return finishTask;
      }
      committed = true;
      wire.write({ v: 1, kind: "quit", nonce: token }, () => {
      });
      return finishTask;
    },
    async joinClosure() {
      if (!await wire.closeTask) throw Error("LINUX_QUIT_CUSTODY_RETAINED");
    },
    abort: () => wire.fail("QUIT_OWNER_ABORTED"),
    summary: () => ({
      ...wire.summary(),
      prepared: record2 !== null,
      accepted,
      idleEOF,
      primarySet: wire.failure().primarySet,
      normalCloseObserved: false,
      releaseAcceptance: false
    })
  });
}

// ../hub/electron/linux-owned-launch.ts
var import_node_path9 = __toESM(require("node:path"));
var import_node_child_process = require("node:child_process");
var import_node_net5 = require("node:net");

// observed-quit-controller.ts
var import_node_fs = require("node:fs");
var import_node_net4 = require("node:net");

// gate-owned-quit.mjs
function createQuitArmGate() {
  let state = "new";
  let ready;
  return Object.freeze({
    start(exchange) {
      if (state !== "new" || typeof exchange !== "function") throw Error("arm gate already bound");
      state = "waiting";
      ready = Promise.resolve().then(exchange).then((result) => {
        state = result === "ARMED" ? "armed" : "failed";
        return state === "armed";
      }, () => {
        state = "failed";
        return false;
      });
      return ready;
    },
    async commit(commit) {
      if (state === "new" || state === "used" || typeof commit !== "function") throw Error("arm gate not ready");
      if (!await ready || state !== "armed") throw Error("supervisor did not arm");
      state = "used";
      return commit();
    }
  });
}

// send-quit-arm.mjs
var import_node_net3 = require("node:net");
var ACK = Buffer.from("ARMED\n");
function sendQuitArm(sock, { pid, startTicks, challenge }, timeoutMs = 2e3) {
  if (!(sock instanceof import_node_net3.Socket) || !sock.readable || !sock.writable || sock.destroyed || !Number.isSafeInteger(pid) || pid < 2 || pid > 2147483647 || typeof startTicks !== "string" || !/^[1-9][0-9]{0,19}$/.test(startTicks) || typeof challenge !== "string" || !/^[a-f0-9]{32}$/.test(challenge) || !Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 4e3)
    return Promise.reject(Error("unbound private arm sender"));
  return new Promise((resolve, reject) => {
    let used = 0, done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sock.off("data", receive);
      sock.off("error", failure);
      sock.off("end", truncated);
      sock.off("close", truncated);
      if (error) reject(error);
      else resolve("ARMED");
    };
    const failure = () => finish(Error("arm connection error"));
    const truncated = () => finish(Error("arm reply incomplete"));
    const receive = (chunk) => {
      if (!Buffer.isBuffer(chunk) || used + chunk.length > ACK.length || !chunk.equals(ACK.subarray(used, used + chunk.length)))
        return finish(Error("unexpected arm reply"));
      used += chunk.length;
      if (used === ACK.length) finish(null);
    };
    const timer = setTimeout(() => finish(Error("arm timeout")), timeoutMs);
    sock.on("data", receive);
    sock.on("error", failure);
    sock.on("end", truncated);
    sock.on("close", truncated);
    sock.write("ARM " + challenge + " " + pid + " " + startTicks + "\n", (error) => {
      if (error) failure();
    });
    witnessPhase("ARM_FRAME_QUEUED");
  });
}

// observed-quit-controller.ts
var SUPERVISOR_FD = 6;
function createLinuxInstallerQuit2(...args) {
  const quit = createLinuxInstallerQuit(...args);
  const gate = createQuitArmGate();
  return Object.freeze({
    ...quit,
    async prepare(input) {
      const challenge = process.env.HUB_TEST_ARM_CHALLENGE;
      if (!challenge || !/^[a-f0-9]{32}$/.test(challenge) || !(0, import_node_fs.fstatSync)(SUPERVISOR_FD).isSocket())
        throw Error("private quit supervisor unavailable");
      witnessPhase("ARM_ENDPOINT_VERIFIED");
    const socket = new import_node_net4.Socket({ fd: SUPERVISOR_FD, allowHalfOpen: true });
      socket.on("error", () => {
      });
      try {
        if (!await gate.start(() => sendQuitArm(socket, {
          pid: input.pid,
          startTicks: String(input.startTicks),
          challenge
        }))) throw Error("private quit supervisor did not arm");
        witnessPhase("ARM_ACKNOWLEDGED");
      } finally {
        socket.destroy();
      }
      return quit.prepare(input);
    },
    commit: () => gate.commit(() => quit.commit())
  });
}

// ../hub/electron/linux-setup-readback-native.ts
var LINUX_SETUP_READBACK_ENV = "DIAGNOSTIC_HUB_SETUP_READBACK";
var LINUX_SETUP_QUIT_ENV = "DIAGNOSTIC_HUB_SETUP_QUIT";

// ../hub/electron/linux-owned-launch.ts
function createLinuxNativeLaunchProcessHost() {
  return Object.freeze({
    spawn: (request) => {
      if (request.quitControl && !request.readback)
        throw Error("LINUX_QUIT_READBACK_REQUIRED");
      const child = (0, import_node_child_process.spawn)(request.executable, [], {
        cwd: request.root,
        env: {
          ...request.environment,
          ...request.readback ? { [LINUX_SETUP_READBACK_ENV]: "1" } : {},
          ...request.quitControl ? { [LINUX_SETUP_QUIT_ENV]: "1" } : {}
        },
        shell: false,
        detached: false,
        stdio: request.quitControl ? ["ignore", "pipe", "pipe", "pipe", "pipe"] : request.readback ? ["ignore", "pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
        windowsHide: false
      });
      const channel2 = child.stdio?.[3];
      if (request.readback && channel2 instanceof import_node_net5.Socket) channel2.allowHalfOpen = true;
      const quitChannel = child.stdio?.[4];
      if (request.quitControl && quitChannel instanceof import_node_net5.Socket)
        quitChannel.allowHalfOpen = true;
      return child;
    }
  });
}
function field(input, key) {
  const value = Object.getOwnPropertyDescriptor(input, key);
  if (!value || !Object.hasOwn(value, "value") || value.get || value.set)
    throw Error("LINUX_LAUNCH_INPUT");
  return value.value;
}
function environment(input, plan) {
  const extra = {};
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !["DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "WAYLAND_DISPLAY"].includes(key))
      throw Error("LINUX_LAUNCH_ENVIRONMENT");
    const value = field(input, key);
    if (typeof value !== "string" || !value.length || value.length > 240 || /[\x00-\x1f\x7f\\]/.test(value))
      throw Error("LINUX_LAUNCH_ENVIRONMENT");
    if (key === "DISPLAY" && !/^:[0-9]{1,3}(?:\.[0-9]{1,2})?$/.test(value))
      throw Error("LINUX_LAUNCH_ENVIRONMENT");
    if (key === "XAUTHORITY" && (import_node_path9.default.posix.normalize(value) !== value || !value.startsWith(plan.host.home + "/")))
      throw Error("LINUX_LAUNCH_ENVIRONMENT");
    if (key === "XDG_RUNTIME_DIR" && value !== "/run/user/" + plan.host.uid)
      throw Error("LINUX_LAUNCH_ENVIRONMENT");
    if (key === "WAYLAND_DISPLAY" && (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value) || value === ".."))
      throw Error("LINUX_LAUNCH_ENVIRONMENT");
    extra[key] = value;
  }
  if (!extra.DISPLAY && !extra.WAYLAND_DISPLAY || extra.WAYLAND_DISPLAY && !extra.XDG_RUNTIME_DIR)
    throw Error("LINUX_LAUNCH_ENVIRONMENT");
  return Object.freeze({
    HOME: plan.host.home,
    XDG_CONFIG_HOME: plan.host.appData,
    PATH: "/usr/bin:/bin",
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    TZ: "UTC",
    LD_LIBRARY_PATH: import_node_path9.default.posix.join(plan.root, "app/usr/lib"),
    ...extra
  });
}
var launchCustody = /* @__PURE__ */ new WeakMap();
var retainedLaunches = /* @__PURE__ */ new Set();
function postSpawnGuardFailure(error) {
  const code = error instanceof Error ? error.message : "";
  switch (code) {
    case "LINUX_LAUNCH_CHANGED": return "GUARD_REVIEW_CHANGED";
    case "LINUX_LAUNCH_ACTIVITY": return "GUARD_ACTIVITY_CHANGED";
    case "NATIVE_PAYLOAD_SIZE":
    case "NATIVE_PAYLOAD_CHANGED":
    case "NATIVE_PAYLOAD_CHECKSUM":
    case "NATIVE_FOREIGN_CONTENT":
    case "NATIVE_INVENTORY_BOUND":
    case "NATIVE_INVENTORY_CHANGED":
      return "GUARD_INVENTORY_REFUSED";
    case "LINUX_LAUNCH_DEADLINE": return "GUARD_PRODUCT_DEADLINE";
    default: return "GUARD_OTHER_REFUSAL";
  }
}
function createLinuxOwnedLaunch(input, window, desktop, operations, processHost, enableReadback = false, quitSelection, sealSelection) {
  if (typeof enableReadback !== "boolean") throw Error("LINUX_LAUNCH_READBACK_MODE");
  if (!operations || !processHost) throw Error("LINUX_LAUNCH_HOST_UNADMITTED");
  const plan = checkedLinuxModelPlan(input);
  if (!["launch", "finalize"].includes(plan.action)) throw Error("LINUX_LAUNCH_PLAN");
  if (plan.action === "finalize" && !enableReadback)
    throw Error("LINUX_FINALIZE_READBACK_REQUIRED");
  if (quitSelection !== void 0 && !enableReadback) throw Error("LINUX_QUIT_READBACK_REQUIRED");
  const binding = {
    root: plan.root,
    installationId: plan.installationId,
    transactionId: plan.transactionId,
    manifestSHA256: plan.review.source.verifiedManifestSHA256,
    version: plan.host.version,
    profile: plan.review.root.profile,
    executable: import_node_path9.default.posix.join(plan.root, "app/diagnostic-hub"),
    uid: plan.host.uid
  }, cooperativeQuit = consumeLinuxOwnedQuitSelection(quitSelection, binding);
  if (sealSelection !== void 0 && !cooperativeQuit) throw Error("LINUX_PAUSE_QUIT_REQUIRED");
  const ops = captureLinuxNativeHost(operations), env = environment(desktop, plan);
  const spawnChild = field(processHost, "spawn");
  if (typeof spawnChild !== "function") throw Error("LINUX_LAUNCH_HOST_UNADMITTED");
  const bounded = {
    startedMs: field(window, "startedMs"),
    deadlineMs: field(window, "deadlineMs")
  };
  const backend = createLinuxNativeBackend(plan, bounded, ops, sealSelection);
  const custody = {
    primarySet: false,
    primary: void 0,
    secondarySet: false,
    secondary: void 0,
    releaseCandidate: void 0,
    releaseReturn: void 0
  };
  let used = false, failed = false, completed = false, spawned = false, exited = false, closed = false;
  let lease = null, reservation = "none";
  let child = null, timer, timerOwned = false;
  let readback = null;
  let quitControl = null, startupConfirmed = false, quitRequested = false, ownedProcess = null, sealInterruption = null;
  let expectedReview = structuredClone(plan.review), initialConfirmed = false, retainedConfirmed = false, recoveredSeal = false;
  let code = "UNSTARTED", pending = null, identityObserved = false;
  const pipes = {
    stdout: { end: false, close: false, bytes: 0 },
    stderr: { end: false, close: false, bytes: 0 }
  };
  let ready = () => {
  }, finished = () => {
  };
  const fail = (reason, cause, hasCause = false) => {
    if (hasCause && !custody.primarySet) {
      custody.primarySet = true;
      custody.primary = cause;
    }
    if (!failed) code = reason;
    failed = true;
    completed = false;
    ready(false);
    finished(false);
    readback?.abort();
    quitControl?.abort();
  };
  const gate = () => {
    if (failed) throw Error("LINUX_LAUNCH_RETAINED");
    const now = ops.now();
    if (!Number.isFinite(now) || now < bounded.startedMs || now >= bounded.deadlineMs) {
      fail("DEADLINE_RETAINED");
      throw Error("LINUX_LAUNCH_DEADLINE");
    }
  };
  const summary = () => Object.freeze({
    verdict: completed ? sealInterruption ? "SEAL_PREPARATION_PAUSED" : recoveredSeal ? "SEAL_RECOVERED_NO_LAUNCH" : "DIRECT_CHILD_CLOSED_RETAINED" : failed ? "RETAINED_UNKNOWN" : "UNSTARTED",
    code,
    pending,
    reservation,
    childOwned: child !== null && !(closed && exited && pipes.stdout.end && pipes.stdout.close && pipes.stderr.end && pipes.stderr.close),
    timerOwned,
    spawned,
    exited,
    closed,
    identityObserved,
    pipes: { stdout: { ...pipes.stdout }, stderr: { ...pipes.stderr } },
    nativeQualified: false,
    productionDispatch: false,
    successorVerified: false,
    wholeGroupRetirement: false,
    readback: readback?.summary() ?? null,
    quitControl: quitControl?.summary() ?? null,
    sealInterrupted: sealInterruption !== null,
    ...plan.action === "finalize" ? { initialConfirmed, retainedConfirmed, sealRecovered: recoveredSeal } : {}
  });
  const guardView = async (running, traceStartup = false) => {
    if (traceStartup) privateStartupOffset("POST_BEGIN");
    gate();
    await backend.kernel.current(lease.handle);
    gate();
    if (traceStartup) privateStartupOffset("POST_LEASE");
    const observed2 = await backend.effects.observe(backend.scope, traceStartup);
    if (traceStartup) privateStartupOffset("POST_OBSERVE");
    gate();
    if (observed2.activity.root !== (running ? "active" : "inactive") || observed2.activity.stage !== "inactive" || observed2.activity.previous !== "inactive")
      throw Error("LINUX_LAUNCH_ACTIVITY");
    const normalized = {
      ...observed2,
      activity: { root: "inactive", stage: "inactive", previous: "inactive" }
    };
    checkedLinuxModelView(normalized, plan);
    if (linuxModelReviewSHA256(normalized) !== linuxModelReviewSHA256(expectedReview))
      throw Error("LINUX_LAUNCH_CHANGED");
  };
  const startupGuard = async (running) => {
    if (!cooperativeQuit) {
      await guardView(running);
      gate();
      return;
    }
    const began = process.hrtime.bigint();
    let passed = false;
    try {
      await guardView(running, running);
      gate();
      passed = true;
    } catch (error) {
      if (running) witnessPhase(postSpawnGuardFailure(error));
      throw error;
    } finally {
      const ms = (process.hrtime.bigint() - began + 999999n) / 1000000n;
      if (ms >= 0n && ms <= 120000n) {
        process.stderr.write("HUB_PRIVATE_GUARD_COST " + (running ? "POST" : "PRE") +
          " " + ms.toString() + " " + (passed ? "PASSED" : "REFUSED") + "\n");
      }
    }
  };
  const releaseReservation = async () => {
    pending = "reservation-release";
    reservation = "unknown";
    try {
      custody.releaseCandidate = backend.kernel.release(lease.handle, lease.identity);
      const released = await custody.releaseCandidate;
      custody.releaseReturn = released;
      if (released !== true) throw Error("LINUX_LAUNCH_RELEASE_ACK");
      lease = null;
      reservation = "none";
    } catch (error) {
      if (!custody.primarySet) {
        custody.primarySet = true;
        custody.primary = error;
      }
      try {
        const retired = backend.diagnostics();
        const handle = lease?.handle;
        if (handle && retired.retainedServers === 0 && retired.retainedSockets === 0 && handle.listening === false && handle.address() === null) {
          lease = null;
          reservation = "none";
        }
      } catch (secondary) {
        custody.secondarySet = true;
        custody.secondary = secondary;
      }
      throw error;
    }
  };
  const requestNormalQuit = async () => {
    if (!cooperativeQuit || !quitControl || !startupConfirmed || !ownedProcess || quitRequested)
      throw Error("LINUX_QUIT_UNADMITTED");
    quitRequested = true;
    gate();
    await guardView(true);
    gate();
    const process2 = await backend.observeLaunchChild(ownedProcess.pid);
    gate();
    if (JSON.stringify(process2) !== JSON.stringify(ownedProcess) || exited || closed)
      throw Error("LINUX_QUIT_PROCESS_CHANGED");
    witnessPhase("QUIT_GUARDS_PASSED");
    const ready2 = await quitControl.prepare(ownedProcess);
    gate();
    if (!ready2 || exited || closed) throw Error("LINUX_QUIT_READINESS");
    await guardView(true);
    gate();
    const after = await backend.observeLaunchChild(ownedProcess.pid);
    gate();
    if (JSON.stringify(after) !== JSON.stringify(ownedProcess) || exited || closed)
      throw Error("LINUX_QUIT_PROCESS_CHANGED");
    if (!await quitControl.commit()) throw Error("LINUX_QUIT_REQUEST_UNCERTAIN");
    gate();
  };
  const controller = Object.freeze({
    summary,
    diagnostics: () => ({ ...backend.diagnostics(), launchPrimarySet: custody.primarySet }),
    readiness: () => failed ? null : readback?.readiness() ?? null,
    sealInterruptionObservation: () => completed && !failed && sealInterruption ? backend.sealInterruptionObservation(sealInterruption) : null,
    async run(...args) {
      if (args.length) throw Error("LINUX_LAUNCH_ARGUMENTS");
      if (used) throw Error("Linux launch invocation is consumed; no retry.");
      used = true;
      retainedLaunches.add(controller);
      try {
        gate();
        pending = "reservation";
        reservation = "unknown";
        const returned = await backend.kernel.acquire({
          root: plan.root,
          uid: plan.host.uid,
          key: backend.scope.key,
          owner: { ...plan.owner }
        });
        lease = returned;
        reservation = lease === null ? "none" : "unknown";
        gate();
        if (!lease) {
          fail("RESERVATION_UNAVAILABLE");
          return summary();
        }
        const actual = await backend.kernel.current(lease.handle);
        gate();
        if (JSON.stringify(actual) !== JSON.stringify(lease.identity))
          throw Error("LINUX_LAUNCH_LEASE");
        lease = { handle: lease.handle, identity: JSON.parse(JSON.stringify(actual)) };
        reservation = "held";
        pending = "prelaunch-review";
        await startupGuard(false);
        if (plan.action === "finalize" && plan.review.history?.cleanup?.seal && plan.review.history.cleanup.seal.state !== "published") {
          pending = "retained-seal-recovery";
          const returned2 = await backend.recoverRetainedSeal(
            backend.scope,
            expectedReview,
            () => {
              gate();
              if (child || spawned || exited || closed)
                throw Error("LINUX_SEAL_RECOVERY_PROCESS");
            }
          );
          expectedReview = {
            ...structuredClone(returned2),
            activity: { root: "inactive", stage: "inactive", previous: "inactive" }
          };
          await guardView(false);
          gate();
          await releaseReservation();
          gate();
          recoveredSeal = true;
          completed = true;
          pending = null;
          code = "SEAL_RECOVERED_NO_LAUNCH";
          retainedLaunches.delete(controller);
          return summary();
        }
        pending = "launch-cache";
        await backend.prepareLaunchCache(backend.scope);
        gate();
        const readyPromise = new Promise((resolve) => {
          ready = resolve;
        }), finishedPromise = new Promise((resolve) => {
          finished = resolve;
        });
        pending = "spawn";
        gate();
        child = Reflect.apply(spawnChild, processHost, [
          Object.freeze({
            executable: import_node_path9.default.posix.join(plan.root, "app/diagnostic-hub"),
            root: plan.root,
            environment: env,
            ...enableReadback ? { readback: true } : {},
            ...cooperativeQuit ? { quitControl: true } : {}
          })
        ]);
        if (!child || typeof child.on !== "function") throw Error("LINUX_LAUNCH_CHILD");
        child.on("error", (error) => fail("CHILD_ERROR_RETAINED", error, true));
        const output = { stdout: child.stdout, stderr: child.stderr };
        for (const pipe of Object.values(output))
          if (pipe && typeof pipe.on === "function")
            pipe.on("error", (error) => fail("PIPE_ERROR_RETAINED", error, true));
        if (enableReadback) {
          const channel2 = child.stdio?.[3];
          if (!channel2) throw Error("LINUX_LAUNCH_READBACK_PIPE");
          readback = createLinuxInstallerReadback(
            channel2,
            {
              root: plan.root,
              installationId: plan.installationId,
              transactionId: plan.transactionId,
              manifestSHA256: plan.review.source.verifiedManifestSHA256,
              version: plan.host.version,
              profile: plan.review.root.profile,
              executable: import_node_path9.default.posix.join(plan.root, "app/diagnostic-hub"),
              uid: plan.host.uid
            },
            void 0,
            () => fail("READBACK_RETAINED"),
            cooperativeQuit ? witnessPhase : void 0
          );
          if (cooperativeQuit) {
            const control = child.stdio?.[4];
            if (!control || control === channel2) throw Error("LINUX_QUIT_PIPE_ALIAS");
            quitControl = createLinuxInstallerQuit2(
              control,
              binding,
              void 0,
              () => {
                if (completed) {
                  completed = false;
                  retainedLaunches.add(controller);
                }
                fail("QUIT_CONTROL_RETAINED");
              }
            );
          }
        }
        const finishIfClosed = () => {
          if (!failed && spawned && exited && closed && pipes.stdout.end && pipes.stdout.close && pipes.stderr.end && pipes.stderr.close)
            finished(true);
        };
        child.on("spawn", () => {
          if (spawned || exited || closed) return fail("CHILD_ORDER_RETAINED");
          spawned = true;
          ready(true);
        });
        child.on("exit", (status, signal) => {
          if (exited || !spawned || status !== 0 || signal !== null)
            return fail("CHILD_EXIT_RETAINED");
          exited = true;
          finishIfClosed();
        });
        child.on("close", (status, signal) => {
          if (closed || !exited || status !== 0 || signal !== null)
            return fail("CHILD_CLOSE_RETAINED");
          closed = true;
          finishIfClosed();
        });
        for (const name2 of ["stdout", "stderr"]) {
          const pipe = output[name2];
          if (!pipe || typeof pipe.on !== "function") throw Error("LINUX_LAUNCH_PIPE");
          pipe.on("data", (chunk) => {
            if (!Buffer.isBuffer(chunk) || pipes[name2].end || pipes[name2].close)
              return fail("PIPE_DATA_RETAINED");
            pipes[name2].bytes = Math.min(65537, pipes[name2].bytes + chunk.byteLength);
            if (pipes[name2].bytes > 65536) fail("PIPE_BOUND_RETAINED");
          });
          pipe.on("end", () => {
            if (pipes[name2].end) return fail("PIPE_ORDER_RETAINED");
            pipes[name2].end = true;
            finishIfClosed();
          });
          pipe.on("close", () => {
            if (pipes[name2].close || !pipes[name2].end)
              return fail("PIPE_CLOSE_RETAINED");
            pipes[name2].close = true;
            finishIfClosed();
          });
        }
        gate();
        const remaining = bounded.deadlineMs - ops.now();
        if (!Number.isFinite(remaining) || remaining <= 0 || remaining > linuxSetupExecutionLimit(plan))
          throw Error("LINUX_LAUNCH_TIMER");
        timerOwned = true;
        timer = ops.later(() => {
          timerOwned = false;
          if (!completed) fail("DEADLINE_RETAINED");
        }, remaining);
        gate();
        pending = "spawn-event";
        if (!await readyPromise) return summary();
        gate();
        if (cooperativeQuit) witnessPhase("CHILD_SPAWNED");
        const pid = child.pid;
        if (!Number.isSafeInteger(pid) || !pid || exited || closed)
          throw Error("LINUX_LAUNCH_PID");
        pending = "child-identity";
        const initialProcess = await backend.observeLaunchChild(pid);
        ownedProcess = initialProcess;
        gate();
        if (exited || closed) throw Error("LINUX_LAUNCH_EARLY_CLOSE");
        identityObserved = true;
        if (cooperativeQuit) witnessPhase("CHILD_IDENTITY_VERIFIED");
        await startupGuard(true);
        if (cooperativeQuit) witnessPhase("POST_SPAWN_GUARD_VERIFIED");
        if (readback) {
          pending = "setup-readback";
          readback.admit(initialProcess);
          if (!await readback.wait()) throw Error("LINUX_LAUNCH_READBACK");
          gate();
          const currentProcess = await backend.observeLaunchChild(pid);
          gate();
          if (JSON.stringify(currentProcess) !== JSON.stringify(initialProcess) || exited || closed)
            throw Error("LINUX_LAUNCH_PROCESS_CHANGED");
          if (!readback.readiness()) throw Error("LINUX_LAUNCH_READBACK_STALE");
          startupConfirmed = true;
          if (cooperativeQuit) witnessPhase("STARTUP_READBACK_VERIFIED");
          if (plan.action === "finalize") {
            const retained5 = Boolean(
              plan.review.history?.cleanup || plan.review.previous
            );
            pending = retained5 ? "retained-finalize" : "initial-finalize";
            const owned = () => {
              gate();
              if (!child || child.pid !== initialProcess.pid || exited || closed)
                throw Error("LINUX_FINALIZE_LIVE_CHANGED");
            };
            const freshAdmission = () => {
              owned();
              if (!readback?.readiness()) throw Error("LINUX_FINALIZE_LIVE_CHANGED");
            };
            let admitted = false;
            const continuing = () => {
              if (!admitted) throw Error("LINUX_FINALIZE_NOT_ADMITTED");
              owned();
            };
            const observeOwner = async () => {
              continuing();
              const current = await backend.observeLaunchChild(initialProcess.pid);
              continuing();
              if (JSON.stringify(current) !== JSON.stringify(initialProcess))
                throw Error("LINUX_FINALIZE_LIVE_CHANGED");
            };
            freshAdmission();
            admitted = true;
            const returned2 = retained5 ? await backend.finalizeRetained(
              backend.scope,
              expectedReview,
              continuing,
              observeOwner
            ) : await backend.finalizeInitial(
              backend.scope,
              expectedReview,
              freshAdmission
            );
            if (isLinuxSealInterruption(returned2)) sealInterruption = returned2;
            const returnedView = sealInterruption ? backend.sealInterruptionObservation(sealInterruption).view : returned2;
            expectedReview = {
              ...structuredClone(returnedView),
              activity: { root: "inactive", stage: "inactive", previous: "inactive" }
            };
            gate();
            const after = await backend.observeLaunchChild(pid);
            gate();
            if (JSON.stringify(after) !== JSON.stringify(initialProcess) || exited || closed || !retained5 && !readback.readiness())
              throw Error("LINUX_FINALIZE_LIVE_CHANGED");
            await guardView(true);
            gate();
            initialConfirmed = !retained5 && !sealInterruption;
            retainedConfirmed = retained5 && !sealInterruption;
          }
        }
        pending = "child-and-pipe-close";
        if (cooperativeQuit) {
          pending = "cooperative-quit";
          await requestNormalQuit();
          pending = "child-and-pipe-close";
        }
        if (!await finishedPromise) return summary();
        gate();
        if (quitControl) {
          await quitControl.joinClosure();
          gate();
        }
        await guardView(false);
        gate();
        await releaseReservation();
        gate();
        pending = "cancel-deadline";
        ops.cancel(timer);
        timerOwned = false;
        gate();
        completed = true;
        pending = null;
        code = sealInterruption ? "SEAL_PREPARATION_PAUSED" : "DIRECT_CLOSE_NO_SUCCESSOR_AUTHORITY";
        retainedLaunches.delete(controller);
      } catch (error) {
        if (!custody.primarySet) {
          custody.primarySet = true;
          custody.primary = error;
        }
        if (!failed) fail("GUARD_OR_HOST_UNCERTAIN");
      }
      return summary();
    }
  });
  launchCustody.set(controller, custody);
  return controller;
}

// observe-owned-quit-port.mjs
var import_node_events = require("node:events");
var import_node_net6 = require("node:net");
function observeOwnedQuitPort(child) {
  const port = child?.stdio?.[4];
  if (!(port instanceof import_node_net6.Socket) || port.destroyed || port.readableEnded || port.readableFlowing === true)
    throw Error("quit port missing or observation attached too late");
  let end = null, seenClose = false, failed = false;
  const onEnd = () => {
    end = process.hrtime.bigint();
  };
  const onErr = () => {
    failed = true;
  };
  const onClose = (hadError) => {
    seenClose = true;
    failed ||= hadError;
  };
  port.once("end", onEnd);
  port.on(import_node_events.errorMonitor, onErr);
  port.once("close", onClose);
  return Object.freeze({
    snapshot() {
      return { peerEOF: end !== null && !failed, peerError: failed, seenClose, tick: end?.toString() ?? null };
    },
    dispose() {
      port.off("end", onEnd);
      port.off(import_node_events.errorMonitor, onErr);
      port.off("close", onClose);
    }
  });
}

// observed-launch-host.ts
var import_node_fs2 = require("node:fs");
var observed;
var unavailable = false;
var identity3;
function createLinuxNativeLaunchProcessHost2() {
  const host = createLinuxNativeLaunchProcessHost();
  return Object.freeze({
    spawn(request) {
      const child = host.spawn(request);
      if (request.quitControl) {
        try {
          if (observed) unavailable = true;
          else {
            observed = observeOwnedQuitPort(child);
            const pid = child.pid;
            if (pid === void 0 || !Number.isSafeInteger(pid) || pid < 2) throw Error("unknown child PID");
            const row = (0, import_node_fs2.readFileSync)("/proc/" + pid + "/stat", "utf8");
            const startTicks = row.slice(row.lastIndexOf(") ") + 2).split(" ")[19];
            if (!/^[1-9][0-9]{0,19}$/.test(startTicks)) throw Error("unknown child start");
            identity3 = Object.freeze({ pid, startTicks });
          }
        } catch {
          unavailable = true;
        }
      }
      return child;
    }
  });
}
function readTestQuitObservation() {
  return unavailable || !observed || !identity3 ? null : { ...identity3, ...observed.snapshot() };
}

// ../hub/electron/linux-permanent-setup.ts
function linuxPermanentArguments(args) {
  const selected = args.slice();
  let special;
  for (let at = 0; at < selected.length; at++) {
    if (selected[at] === "--operation" && ["resume", "uninstall-current", "finalize"].includes(selected[at + 1])) {
      special = selected[at + 1];
      selected[at + 1] = "review";
    }
  }
  const choices = linuxReviewArguments(selected);
  if ((choices.operation === "launch" || special === "finalize") && selected.includes("--no-launch"))
    throw Error("LINUX_PERMANENT_ARGUMENT_CONFLICT");
  if (choices.operation === "review" && !special)
    throw Error("LINUX_PERMANENT_OPERATION_REQUIRED");
  return {
    ...choices,
    operation: special ?? choices.operation
  };
}
var retained4 = /* @__PURE__ */ new Set();
var ownedFixtures = /* @__PURE__ */ new WeakMap();
var recoveryRestrictions = /* @__PURE__ */ new WeakMap();
function runLinuxPermanentOwnedFixture(host, choices, dataHome, prompts, desktop, mode) {
  choices = structuredClone(choices);
  if (!["normal-quit", "normal-finalize", "seal-preparation"].includes(mode) || choices.operation !== (mode === "normal-quit" ? "launch" : "finalize") || choices.menu !== false || choices.terminal !== true)
    throw Error("LINUX_OWNED_FIXTURE_SELECTION");
  const selection = Object.freeze({});
  ownedFixtures.set(selection, mode);
  return runLinuxPermanentSetup(host, choices, dataHome, prompts, desktop, selection);
}
var owners3 = /* @__PURE__ */ new WeakMap();
function closedPausedReview(owner2) {
  const state = owners3.get(owner2), launch = state?.launch;
  if (!state || state.phase !== "fixture-paused" || state.primarySet || !launch)
    throw Error("LINUX_SEAL_RECOVERY_OWNER");
  const summary = launch.summary(), diagnostics = launch.diagnostics();
  const native = state.native?.diagnostics(), preparation = state.preparation?.diagnostics().backend;
  if (summary.verdict !== "SEAL_PREPARATION_PAUSED" || summary.sealInterrupted !== true || summary.pending !== null || summary.childOwned !== false || summary.timerOwned !== false || summary.reservation !== "none" || summary.spawned !== true || summary.exited !== true || summary.closed !== true || summary.initialConfirmed !== false || summary.retainedConfirmed !== false || summary.sealRecovered !== false || summary.readback?.closed !== true || summary.readback.failed !== false || summary.quitControl?.closed !== true || summary.quitControl.failed !== false || diagnostics.failed !== false || diagnostics.launchPrimarySet !== false || diagnostics.pending !== null || diagnostics.retainedFDs !== 0 || diagnostics.retainedDirs !== 0 || diagnostics.retainedServers !== 0 || diagnostics.retainedSockets !== 0 || diagnostics.retainedTimers !== 0 || native?.failed !== false || native.retainedFDs !== 0 || preparation?.failed !== false || preparation.pending !== null || preparation.retainedFDs !== 0 || preparation.retainedDirs !== 0 || preparation.retainedServers !== 0 || preparation.retainedSockets !== 0 || preparation.retainedTimers !== 0)
    throw Error("LINUX_SEAL_RECOVERY_OWNER");
  const observation = launch.sealInterruptionObservation();
  if (!observation || observation.view.history?.cleanup?.seal?.state !== "preparing")
    throw Error("LINUX_SEAL_RECOVERY_OWNER");
  return {
    ...structuredClone(observation.view),
    activity: { root: "inactive", stage: "inactive", previous: "inactive" }
  };
}
async function runLinuxPermanentSetup(host, choices, dataHome, prompts, desktop, fixtureSelection) {
  let fixtureMode;
  let recovery;
  if (fixtureSelection !== void 0) {
    fixtureMode = ownedFixtures.get(fixtureSelection);
    if (!fixtureMode) throw Error("LINUX_OWNED_FIXTURE_SELECTION");
    recovery = recoveryRestrictions.get(fixtureSelection);
    if (fixtureMode === "seal-recovery" && !recovery)
      throw Error("LINUX_SEAL_RECOVERY_SELECTION");
    ownedFixtures.delete(fixtureSelection);
    recoveryRestrictions.delete(fixtureSelection);
  }
  host = structuredClone(host);
  choices = structuredClone(choices);
  if (![
    "install",
    "repair",
    "update",
    "rollback",
    "resume",
    "launch",
    "uninstall-current",
    "finalize"
  ].includes(choices.operation))
    throw Error("LINUX_PERMANENT_OPERATION_REQUIRED");
  const startedMs = prompts.now(), deadlineMs = startedMs + LINUX_SETUP_STANDARD_WINDOW_MS;
  if (!Number.isFinite(startedMs)) throw Error("LINUX_PERMANENT_CLOCK");
  const owner2 = Object.freeze({});
  const state = {
    phase: "source",
    primarySet: false
  };
  owners3.set(owner2, state);
  retained4.add(owner2);
  const gate = () => {
    const now = prompts.now();
    if (!Number.isFinite(now) || now < startedMs || now >= deadlineMs)
      throw Error("LINUX_PERMANENT_DEADLINE");
  };
  const requireRecovery = (view) => {
    if (!recovery) return;
    if (linuxModelReviewSHA256(closedPausedReview(recovery.owner)) !== recovery.reviewSHA256 || view && (view.history?.cleanup?.seal?.state !== "preparing" || linuxModelReviewSHA256(view) !== recovery.reviewSHA256))
      throw Error("LINUX_SEAL_RECOVERY_CHANGED");
  };
  try {
    requireRecovery();
    const bytes = await linuxReviewDisk.bytes(
      import_node_path10.default.posix.join(host.sourceRoot, SETUP_PAYLOAD),
      MAX_INSTALLATION_MANIFEST_BYTES,
      host.uid
    );
    gate();
    const manifest2 = validateInstallationManifest(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    );
    if (manifest2.version !== host.version) throw Error("LINUX_PERMANENT_SOURCE_VERSION");
    if (fixtureMode === "normal-quit") witnessPhase("DESCRIPTOR_READY");
    state.candidate = createLinuxNativeHost(host.sourceRoot, manifest2);
    state.native = await state.candidate;
    if (fixtureMode === "normal-quit") witnessPhase("NATIVE_READY");
    gate();
    state.phase = "preparing";
    if (choices.operation === "uninstall-current") {
      if (choices.menu) throw Error("LINUX_UNINSTALL_INITIAL_NO_MENU_REQUIRED");
      state.uninstall = prepareLinuxNativeUninstallDriver(
        { host, root: choices.root },
        { startedMs, deadlineMs },
        state.native.operations,
        state.native.owner
      );
      const review2 = await state.uninstall.inspect();
      gate();
      state.phase = "prompt";
      const request2 = {
        detail: state.uninstall.describe(review2),
        menu: false,
        deadlineMs,
        confirmation: "apply"
      };
      let reply2 = await (choices.terminal ? prompts.terminal : prompts.gui).review(request2);
      gate();
      if (reply2.status === "unavailable" && !choices.terminal) {
        reply2 = await prompts.terminal.review(request2);
        gate();
      }
      if (reply2.status === "cancelled") {
        state.phase = "cancelled";
        return Object.freeze({ status: "cancelled", owner: owner2 });
      }
      if (reply2.status !== "confirmed" || reply2.menu !== false)
        throw Error("LINUX_PERMANENT_PROMPT_UNSETTLED");
      state.phase = "fresh-review";
      const fresh3 = await state.uninstall.inspect();
      gate();
      if (state.uninstall.reviewHash(fresh3) !== state.uninstall.reviewHash(review2))
        throw Error("LINUX_PERMANENT_REVIEW_CHANGED");
      state.phase = "uninstall-current";
      const result2 = await state.uninstall.run(fresh3, true);
      state.phase = result2.status === "current-payload-removed" ? "finished" : result2.status;
      return Object.freeze({ status: result2.status, owner: owner2, result: result2 });
    }
    state.preparation = prepareLinuxNativeDriver(
      { host, root: choices.root, action: choices.operation, dataHome, menu: choices.menu },
      { startedMs, deadlineMs },
      state.native.operations,
      state.native.owner
    );
    if (fixtureMode === "normal-quit") witnessPhase("DRIVER_READY");
    let review;
    try {
      review = await state.preparation.inspect();
    } catch (error) {
      if (fixtureMode === "normal-quit")
        witnessPhase(cooperativeInspectionFailure(state.preparation.diagnostics().backend.code, host.uid));
      throw error;
    }
    if (fixtureMode === "normal-quit") witnessPhase("REVIEW_INSPECTED");
    gate();
    requireRecovery(review);
    if (state.preparation.canRefuseKnownActiveRepair()) {
      const native = state.native.diagnostics();
      if (native.stage === "ready" && native.loadAttempted && native.loaded && native.retainedModule && native.retainedOriginalBytes > 0 && native.retainedFDs === 1 && !native.failed && !native.firstFailureRetained) {
        state.phase = "refused";
        return Object.freeze({ status: "refused", owner: owner2 });
      }
    }
    if (choices.operation === "finalize" && (review.journal === null || review.journal.phase === "candidate-confirmed") && (!review.history?.cleanup?.seal || review.history.cleanup.seal.state === "published")) {
      const fresh3 = await state.preparation.inspect();
      gate();
      if (linuxModelReviewSHA256(fresh3) !== linuxModelReviewSHA256(review))
        throw Error("LINUX_PERMANENT_REVIEW_CHANGED");
      state.phase = "finished";
      return Object.freeze({
        status: review.history?.cleanup ? "previous-generation-already-finalized" : "initial-already-completed",
        owner: owner2
      });
    }
    state.phase = "prompt";
    const request = {
      detail: state.preparation.describe(review) + (fixtureMode === "seal-preparation" ? "\nOwned fixture: pause after the durable seal intent, before confirmed-journal bytes or publication, then request ordinary app quit. This removes the previous application payload as described above, but the paused result is not completed Finalize. Original records and profile remain retained." : fixtureMode === "normal-finalize" ? "\nOwned fixture: complete the described Finalize, then request ordinary app quit through its inherited control channel. No signal or cleanup is performed." : fixtureMode === "normal-quit" ? "\nOwned fixture: after verified startup, request ordinary app quit through its inherited control channel. No signal or cleanup is performed." : ""),
      menu: choices.menuExplicit === false ? state.preparation.menuSelected(review) : choices.menu,
      deadlineMs,
      confirmation: "apply"
    };
    const requestReview = recovery ? async (port) => {
      requireRecovery();
      const reply2 = await port.review(request);
      requireRecovery();
      return reply2;
    } : (port) => port.review(request);
    if (fixtureMode === "normal-quit") witnessPhase("PROMPT_ENTERED");
    let reply = await requestReview(choices.terminal ? prompts.terminal : prompts.gui);
    gate();
    if (reply.status === "unavailable" && !choices.terminal) {
      reply = await requestReview(prompts.terminal);
      gate();
    }
    if (reply.status === "cancelled") {
      state.phase = "cancelled";
      return Object.freeze({ status: "cancelled", owner: owner2 });
    }
    if (reply.status !== "confirmed" || typeof reply.menu !== "boolean")
      throw Error("LINUX_PERMANENT_PROMPT_UNSETTLED");
    if (fixtureMode === "normal-quit") witnessPhase("REVIEW_CONFIRMED");
    state.phase = "fresh-review";
    const fresh2 = await state.preparation.inspect();
    gate();
    requireRecovery(fresh2);
    if (linuxModelReviewSHA256(fresh2) !== linuxModelReviewSHA256(review))
      throw Error("LINUX_PERMANENT_REVIEW_CHANGED");
    const plan = state.preparation.plan(fresh2, reply.menu);
    if (choices.operation === "launch" || choices.operation === "finalize") {
      state.phase = "launch";
      const quitSelection = fixtureMode === "normal-quit" || fixtureMode === "normal-finalize" || fixtureMode === "seal-preparation" ? createLinuxOwnedQuitSelection({
        root: plan.root,
        installationId: plan.installationId,
        transactionId: plan.transactionId,
        manifestSHA256: plan.review.source.verifiedManifestSHA256,
        version: plan.host.version,
        profile: plan.review.root.profile,
        executable: import_node_path10.default.posix.join(plan.root, "app/diagnostic-hub"),
        uid: plan.host.uid
      }) : void 0;
      const sealSelection = fixtureMode === "seal-preparation" ? createLinuxSealInterruptionSelection() : void 0;
      let launchWindow = { startedMs, deadlineMs };
      const executionLimit = linuxSetupExecutionLimit(plan);
      if (executionLimit > LINUX_SETUP_STANDARD_WINDOW_MS) {
        const executionStart = prompts.now();
        if (!Number.isFinite(executionStart) || executionStart < startedMs || executionStart >= deadlineMs)
          throw Error("LINUX_PERMANENT_DEADLINE");
        launchWindow = {
          startedMs: executionStart,
          deadlineMs: executionStart + executionLimit
        };
      }
      state.launch = createLinuxOwnedLaunch(
        plan,
        launchWindow,
        desktop,
        state.native.operations,
        createLinuxNativeLaunchProcessHost2(),
        true,
        quitSelection,
        sealSelection
      );
      if (fixtureMode === "normal-quit") witnessPhase("LAUNCH_ENTERED");
      const result2 = await state.launch.run();
      if (fixtureMode === "seal-preparation" && result2.verdict === "SEAL_PREPARATION_PAUSED") {
        state.phase = "fixture-paused";
        return Object.freeze({
          status: "fixture-seal-preparation-paused",
          owner: owner2,
          result: result2,
          interruption: state.launch.sealInterruptionObservation(),
          releaseAcceptance: false
        });
      }
      state.phase = result2.verdict === "RETAINED_UNKNOWN" ? "retained-unknown" : ["DIRECT_CHILD_CLOSED_RETAINED", "SEAL_RECOVERED_NO_LAUNCH"].includes(
        result2.verdict
      ) ? "finished" : "refused";
      if (choices.operation === "finalize")
        return Object.freeze({
          status: state.phase === "finished" ? result2.sealRecovered === true ? "previous-generation-seal-recovered" : result2.retainedConfirmed === true ? "previous-generation-finalized" : result2.initialConfirmed === true ? "initial-finalized" : state.phase : state.phase,
          owner: owner2,
          result: result2
        });
      return Object.freeze({ status: "launch", owner: owner2, result: result2 });
    }
    state.phase = "transaction";
    const result = await state.preparation.run(plan);
    state.phase = result.verdict === "RETAINED_UNKNOWN" ? "retained-unknown" : ["ACTIVE_PREVIOUS_RETAINED", "ROLLED_BACK_RETAINED"].includes(result.verdict) ? "finished" : "refused";
    return Object.freeze({ status: state.phase, owner: owner2, result });
  } catch (error) {
    state.primarySet = true;
    state.primary = error;
    state.candidate ??= linuxNativeHostFailureCustody(error);
    state.phase = "retained-unknown";
    return Object.freeze({ status: "retained-unknown", owner: owner2 });
  }
}
function linuxPermanentSetupDiagnostics(owner2) {
  const state = owners3.get(owner2);
  if (!state) throw Error("LINUX_PERMANENT_OWNER");
  return Object.freeze({
    phase: state.phase,
    primarySet: state.primarySet,
    native: state.native?.diagnostics(),
    backend: state.preparation?.diagnostics(),
    uninstall: state.uninstall?.diagnostics(),
    launch: state.launch?.summary()
  });
}

// ../hub/electron/linux-setup-prompts.ts
var clockDefault = {
  now: () => performance.now(),
  set: setTimeout,
  clear: clearTimeout,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};
function linuxTerminalPrompt(clock = clockDefault, supplied) {
  const ops = supplied ?? {
    platform: process.platform,
    uid: () => process.getuid(),
    euid: () => process.geteuid(),
    fs: physicalFS
  }, pending = /* @__PURE__ */ new Set();
  return {
    hasPending: () => pending.size !== 0,
    async review(request) {
      if (ops.platform !== "linux" || !Number.isSafeInteger(ops.uid()) || ops.uid() <= 0 || ops.euid() !== ops.uid())
        return { status: "unavailable" };
      const started = clock.now();
      const phaseDeadline = Math.min(request.deadlineMs, started + 6e4), fs2 = ops.fs, C = fs2.constants;
      const gate = () => {
        const now = clock.now();
        if (!Number.isFinite(now) || !Number.isFinite(phaseDeadline) || now < started || now >= phaseDeadline)
          throw Error("TTY_DEADLINE");
      };
      let fd;
      try {
        gate();
        for (const flag of [C.O_NOFOLLOW, C.O_NONBLOCK, C.O_NOCTTY])
          if (!Number.isInteger(flag) || flag === 0) throw Error("TTY_FLAG");
        fd = fs2.openSync("/dev/tty", C.O_RDWR | C.O_NOFOLLOW | C.O_NONBLOCK | C.O_NOCTTY);
        pending.add(fd);
        gate();
      } catch {
        return { status: pending.size ? "unknown" : "unavailable" };
      }
      try {
        if (!fs2.fstatSync(fd).isCharacterDevice()) throw Error("TTY_TYPE");
        gate();
        const bytes = Buffer.from(
          "\n" + request.detail + (request.confirmation === "apply" ? '\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: ' : '\nType "review menu" or "review no-menu"; Enter/cancel leaves everything unchanged: ')
        );
        if (bytes.length > 16384) throw Error("TTY_BOUND");
        let at = 0;
        while (at < bytes.length) {
          gate();
          const count2 = fs2.writeSync(fd, bytes, at, bytes.length - at);
          gate();
          if (!Number.isInteger(count2) || count2 <= 0) throw Error("TTY_WRITE");
          at += count2;
        }
        const buffer = Buffer.alloc(1025);
        let total = 0;
        for (; ; ) {
          gate();
          let count2 = 0, wouldBlock = false;
          try {
            count2 = fs2.readSync(fd, buffer, total, buffer.length - total, null);
          } catch (error) {
            if (!["EAGAIN", "EWOULDBLOCK"].includes(
              error.code ?? ""
            ))
              throw error;
            wouldBlock = true;
          }
          gate();
          if (!Number.isInteger(count2) || count2 < 0) throw Error("TTY_READ");
          if (count2 === 0 && !wouldBlock) {
            gate();
            fs2.closeSync(fd);
            pending.delete(fd);
            gate();
            return { status: "cancelled" };
          }
          total += count2;
          if (total > 1024) throw Error("TTY_BOUND");
          if (buffer.subarray(0, total).includes(10)) break;
          if (count2 === 0) await clock.wait(25);
        }
        const line = new TextDecoder("utf-8", { fatal: true }).decode(
          buffer.subarray(0, total)
        );
        if (!/^[^\r\n]*\r?\n$/.test(line)) throw Error("TTY_MULTILINE");
        gate();
        fs2.closeSync(fd);
        pending.delete(fd);
        gate();
        const choice = line.trim();
        const verb = request.confirmation === "apply" ? "apply" : "review";
        if (choice === verb + " menu") return { status: "confirmed", menu: true };
        if (choice === verb + " no-menu") return { status: "confirmed", menu: false };
        return { status: "cancelled" };
      } catch {
        return { status: "unknown" };
      }
    }
  };
}

// cooperative-guest-caller.ts
async function runCooperativeGuest(host, choices, dataHome, prompts, desktop) {
  const result = await runLinuxPermanentOwnedFixture(host, choices, dataHome, prompts, desktop, "normal-quit");
  const custody = linuxPermanentSetupDiagnostics(result.owner);
  const launch = custody.launch;
  const r = launch?.readback;
  const q = launch?.quitControl;
  const confirmed = result.status === "launch" && custody.phase === "finished" && custody.primarySet === false && launch?.verdict === "DIRECT_CHILD_CLOSED_RETAINED" && launch.code === "DIRECT_CLOSE_NO_SUCCESSOR_AUTHORITY" && launch.childOwned === false && launch.timerOwned === false && launch.pending === null && launch.reservation === "none" && launch.spawned === true && launch.exited === true && launch.closed === true && launch.identityObserved === true && r?.closed === true && r.failed === false && q?.accepted === true && q.closed === true && q.failed === false && q.retained === false && q.pendingWrites === 0 && q.releaseAcceptance === false;
  return Object.freeze({
    owner: result.owner,
    channelObservation: confirmed ? "accepted-and-closed" : "unconfirmed",
    processExitVerified: false,
    releaseQualified: false
  });
}

// guest_observation_projection.mjs
function projectGuestQuit(ack, observation) {
  if (ack !== "accepted-and-closed" || !observation || observation.peerEOF !== true || observation.peerError !== false || observation.seenClose !== true || typeof observation.tick !== "string" || !/^\d{1,20}$/.test(observation.tick) || !Number.isSafeInteger(observation.pid) || observation.pid < 2 || typeof observation.startTicks !== "string" || !/^[1-9][0-9]{0,19}$/.test(observation.startTicks))
    throw Error("cooperative quit transport evidence incomplete");
  return Object.freeze({
    status: "peer-eof-observed",
    pid: observation.pid,
    startTicks: observation.startTicks,
    observedAtTicks: observation.tick,
    processExitVerified: false,
    releaseQualified: false
  });
}

// guest-quit-receipt.mjs
var nonce2 = /^[a-f0-9]{32}$/;
var count = /^[1-9][0-9]{0,19}$/;
var prefix = "HUB_GUEST_QUIT_V1";
function formatGuestQuitReceipt(challenge, observation) {
  if (typeof challenge !== "string" || !nonce2.test(challenge) || observation?.status !== "peer-eof-observed" || observation.processExitVerified !== false || observation.releaseQualified !== false || !Number.isSafeInteger(observation.pid) || observation.pid < 2 || observation.pid > 2147483647 || typeof observation.startTicks !== "string" || !count.test(observation.startTicks) || typeof observation.observedAtTicks !== "string" || !count.test(observation.observedAtTicks))
    throw Error("invalid private quit receipt");
  return [prefix, challenge, observation.pid, observation.startTicks, observation.observedAtTicks, "APP_PROTOCOL_ACCEPTED"].join(" ");
}

// cooperative-guest-entry.ts
var privateStartupEpoch;
function witnessPhase(label) {
  if (label === "LAUNCH_ENTERED") privateStartupEpoch = process.hrtime.bigint();
  const checkpoint = {
    CHILD_SPAWNED: "SPAWN",
    CHILD_IDENTITY_VERIFIED: "IDENTITY",
    POST_SPAWN_GUARD_VERIFIED: "GUARD"
  }[label];
  if (checkpoint) privateStartupOffset(checkpoint);
  process.stderr.write("HUB_COOPERATIVE_LAUNCHER_PHASE " + label + "\n");
}
function privateStartupOffset(checkpoint) {
  if (privateStartupEpoch !== undefined) {
    const ms = (process.hrtime.bigint() - privateStartupEpoch + 999999n) / 1000000n;
    if (ms >= 0n && ms <= 120000n)
      process.stderr.write("HUB_PRIVATE_STARTUP_OFFSET " + checkpoint + " " + ms.toString() + "\n");
  }
}
function cooperativeInspectionFailure(code, uid, stat = physicalFS.lstatSync) {
  if (code === "NATIVE_DIRECTORY_IDENTITY") {
    try {
      const proc = stat("/proc");
      if (proc.uid !== 0 && proc.uid !== uid) return "INSPECT_PROC_OWNER";
    } catch {
      return "INSPECT_PROC_UNREADABLE";
    }
    return "INSPECT_DIRECTORY";
  }
  if (code === "NATIVE_HOST_IDENTITY") return "INSPECT_HOST_IDENTITY";
  if (code === "NATIVE_PREPARATION_JOURNAL") return "INSPECT_JOURNAL";
  if (code === "NATIVE_DEADLINE") return "INSPECT_DEADLINE";
  return "INSPECT_OTHER";
}
var home = "/home/tester";
var root = home + "/installed";
var version2 = "0.6.0";
async function runCooperativeGuestEntry() {
  const uid2 = process.getuid?.(), euid2 = process.geteuid?.();
  const display = process.env.DISPLAY;
  const auth = process.env.XAUTHORITY;
  if (process.platform !== "linux" || process.arch !== "x64" || !process.versions.electron || process.env.ELECTRON_RUN_AS_NODE !== "1" || uid2 === void 0 || uid2 <= 0 || uid2 !== euid2 || process.env.HOME !== home || !display || !/^:[0-9]+(?:\.0)?$/.test(display) || !auth?.startsWith(home + "/") || auth.split("/").includes("..") || !process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("COOPERATIVE_GUEST_PRECONDITIONS");
  witnessPhase("RUNTIME_READY");
  const choices = linuxPermanentArguments([
    "--install-directory",
    root,
    "--version",
    version2,
    "--operation",
    "launch",
    "--terminal",
    "--no-menu"
  ]);
  const terminal = linuxTerminalPrompt();
  const result = await runCooperativeGuest({
    platform: "linux",
    arch: "x64",
    uid: uid2,
    euid: euid2,
    home,
    appData: home + "/config",
    sourceRoot: home + "/envelope",
    version: version2
  }, choices, home + "/data", {
    terminal,
    gui: { review: async () => ({ status: "unavailable" }), hasPending: () => false },
    now: () => performance.now()
  }, { DISPLAY: display, XAUTHORITY: auth });
  return projectGuestQuit(result.channelObservation, readTestQuitObservation());
}
async function runCooperativeGuestReceipt() {
  const challenge = process.env.HUB_TEST_ARM_CHALLENGE;
  if (typeof challenge !== "string" || !/^[a-f0-9]{32}$/.test(challenge))
    throw Error("COOPERATIVE_GUEST_CHALLENGE");
  return formatGuestQuitReceipt(challenge, await runCooperativeGuestEntry());
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  runCooperativeGuestEntry,
  runCooperativeGuestReceipt
});
