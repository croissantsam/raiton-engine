//! Declarative partial updates: `<template for>`.
//!
//! A `<template for="name">` element patches the first marker that matches its
//! `for` value in its scope. The marker is a processing instruction with the
//! target `marker` or `start` and a `name` pseudo-attribute. A `start` marker
//! extends to its matching `end` marker, or to the end of its parent. The
//! contents of the template replace the marker range and the template leaves
//! the tree. A template with no matching marker stays a regular template.
//!
//! This module holds the shared algorithm. The live document parser calls it
//! when a template closes, and the fragment parser calls it on the finished
//! fragment so every HTML setter applies the same rules.
mod markers;
mod patch;
mod stream;
mod types;

pub(crate) use patch::*;
pub(crate) use stream::*;
pub(crate) use types::*;
