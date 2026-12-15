<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use stdClass;

/**
 * The documents the viewer was given, sorted out: the pipelines (`turnout.pipeline/1`), by name
 * and version, and the runs (`turnout.trace/1`), each saying whether it is an example (a run the
 * tests kept, from a folder of examples) or one that happened. Each document says what it is, so where the
 * files are, and how they are named, does not matter. One that is not one of them, or not of the
 * shape the viewer needs, is skipped, with the reason. Only that shape is looked at here: checking
 * every document against its JSON Schema on every request is too slow for a folder of runs (the
 * server checks the one document it gives, see SchemaCheck).
 */
final readonly class Library
{
    public const string PIPELINE = 'turnout.pipeline/1';
    public const string TRACE = 'turnout.trace/1';

    /**
     * @param array<string, list<array{version: string, modified: int, file: string, document: stdClass}>> $pipelines
     *     every version of every pipeline, by name; the newest first
     * @param list<array{trace: stdClass, example: bool}> $traces the runs, newest first
     * @param list<array{file: string, reason: string}> $skipped
     */
    private function __construct(
        private array $pipelines,
        private array $traces,
        public array $skipped,
    ) {
    }

    /** @param iterable<Document> $documents */
    public static function of(iterable $documents): self
    {
        $pipelines = [];
        $traces = [];
        $skipped = [];
        foreach ($documents as $read) {
            $document = $read->data instanceof stdClass ? $read->data : null;
            $format = $document->format ?? null;
            $problem = $document !== null && ($format === self::PIPELINE || $format === self::TRACE)
                ? self::shapeProblem($format, $document)
                : null;
            if ($problem !== null) {
                $skipped[] = ['file' => $read->file, 'reason' => "not a valid $format document: $problem"];
            } elseif ($document !== null && $format === self::PIPELINE && is_string($document->name)) {
                $pipelines[$document->name][] = [
                    'version' => is_string($document->version ?? null) ? $document->version : '',
                    'modified' => $read->modified,
                    'file' => $read->file,
                    'document' => $document,
                ];
            } elseif ($document !== null && $format === self::TRACE) {
                $traces[] = ['trace' => $document, 'example' => $read->example];
            } else {
                $skipped[] = ['file' => $read->file, 'reason' => self::reasonFor($format)];
            }
        }
        $sorted = [];
        foreach ($pipelines as $name => $versions) {
            // the newest first: the one changed last; of two changed in the same second, the
            // file named last
            usort(
                $versions,
                static fn (array $a, array $b): int => [$b['modified'], $b['file']] <=> [$a['modified'], $a['file']],
            );
            // a version found in two files: the first is the one given
            $sorted[$name] = $versions;
        }
        // newest first: a trace's id starts with the time it was recorded
        usort($traces, static fn (array $a, array $b): int => self::id($b['trace']) <=> self::id($a['trace']));

        return new self($sorted, $traces, $skipped);
    }

    /** @return list<string> the pipelines' names, in alphabetical order */
    public function names(): array
    {
        $names = array_map(strval(...), array_keys($this->pipelines));
        usort($names, static fn (string $a, string $b): int => strcasecmp($a, $b) ?: strcmp($a, $b));

        return $names;
    }

    /**
     * The pipeline of a name: its newest version (the file changed last), or the version asked for
     * (a run's: replayed on the board it ran on).
     */
    public function pipeline(string $name, ?string $version = null): ?stdClass
    {
        foreach ($this->pipelines[$name] ?? [] as $known) {
            if ($version === null || $known['version'] === $version) {
                return $known['document'];
            }
        }

        return null;
    }

    /**
     * The runs of a pipeline, newest first, as the list shows them: their events left out, whether
     * the version each ran on is among the documents (it can be replayed on it), and whether it is
     * an example.
     *
     * @return list<array<string, mixed>>
     */
    public function runs(string $name): array
    {
        $runs = [];
        foreach ($this->traces as ['trace' => $trace, 'example' => $example]) {
            if (($trace->pipeline ?? null) !== $name) {
                continue;
            }
            $run = [];
            foreach (['id', 'label', 'at', 'ms', 'outcome', 'failed', 'result', 'version'] as $field) {
                if (property_exists($trace, $field)) {
                    $run[$field] = $trace->$field;
                }
            }
            $version = $trace->version ?? null;
            $run['versionKept'] = !is_string($version) || $this->pipeline($name, $version) !== null;
            $run['example'] = $example;
            $runs[] = $run;
        }

        return $runs;
    }

    /** @return list<stdClass> every run, of every pipeline, newest first */
    public function traces(): array
    {
        return array_map(static fn (array $known): stdClass => $known['trace'], $this->traces);
    }

    /** One run of a pipeline, with its events. */
    public function trace(string $name, string $id): ?stdClass
    {
        foreach ($this->traces as ['trace' => $trace]) {
            if (($trace->pipeline ?? null) === $name && self::id($trace) === $id) {
                return $trace;
            }
        }

        return null;
    }

    /** What the viewer can't do without: a pipeline's name and stages; a run's id, pipeline and events. */
    private static function shapeProblem(string $format, stdClass $document): ?string
    {
        if ($format === self::PIPELINE) {
            return is_string($document->name ?? null) && is_array($document->stages ?? null)
                ? null
                : 'a pipeline has a name and stages';
        }

        return is_string($document->id ?? null)
            && is_string($document->pipeline ?? null)
            && is_array($document->events ?? null)
            ? null
            : 'a run has an id, its pipeline and its events';
    }

    private static function id(stdClass $trace): string
    {
        return is_string($trace->id ?? null) ? $trace->id : '';
    }

    private static function reasonFor(mixed $format): string
    {
        if (!is_string($format)) {
            return 'not a Turnout document (no format)';
        }
        if (str_starts_with($format, 'turnout.pipeline/') || str_starts_with($format, 'turnout.trace/')) {
            return "format $format: this viewer reads " . self::PIPELINE . ' and ' . self::TRACE;
        }

        return "format $format: not a Turnout document";
    }
}
