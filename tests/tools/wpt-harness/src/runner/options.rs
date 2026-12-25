//! The options and errors of a suite run.

use super::*;
use crate::runner::support::DEFAULT_FILE_TIME_LIMIT;

/// A run that could not start or finish.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// The directory has no test file.
    NoTests {
        /// Directory that was searched.
        directory: PathBuf,
    },
    /// A directory could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// The loopback server could not start.
    Server(String),
    /// The requested shard is outside its split.
    InvalidShard {
        /// Zero-based shard index that was requested.
        index: usize,
        /// Number of shards in the split.
        count: usize,
    },
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoTests { directory } => {
                write!(formatter, "no test files in {}", directory.display())
            }
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Server(message) => formatter.write_str(message),
            Self::InvalidShard { index, count } => {
                write!(formatter, "shard {index} is outside a split of {count}")
            }
        }
    }
}

impl Error for RunError {}

/// One shard of a split that keeps every directory whole.
///
/// The directories of the run are ordered from the largest to the smallest and
/// each one goes to the lightest shard, so every shard holds about the same
/// number of files. Files of one directory never land in two shards.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shard {
    /// Zero-based index of the shard to run.
    pub index: usize,
    /// Total number of shards in the split.
    pub count: usize,
}

/// Options for one suite run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunOptions {
    /// Run only files whose path contains one of these parts.
    ///
    /// An empty list runs every file.
    pub filters: Vec<String>,
    /// Number of files to run at the same time.
    ///
    /// One runs the files in path order. More uses one worker thread per
    /// slot, each with its own page, while they share the loopback server.
    pub jobs: usize,
    /// Wall-clock limit for one file, in seconds.
    pub file_time_limit: u64,
    /// Run one shard of a directory-balanced split.
    ///
    /// `None` runs every file. An empty shard runs no file and writes a
    /// results file with no outcome.
    pub shard: Option<Shard>,
    /// Run only the files directly in `directory`, not in its subfolders.
    ///
    /// This gives the root files of an area their own scope, beside the
    /// subfolder scopes of `--list`.
    pub direct: bool,
}

impl Default for RunOptions {
    fn default() -> Self {
        Self {
            filters: Vec::new(),
            jobs: 1,
            file_time_limit: DEFAULT_FILE_TIME_LIMIT,
            shard: None,
            direct: false,
        }
    }
}
