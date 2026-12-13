<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Opis\JsonSchema\Errors\ErrorFormatter;
use Opis\JsonSchema\Validator;
use stdClass;
use Turnout\Schemas\Schemas;
use UnexpectedValueException;

use function Safe\file_get_contents;
use function Safe\json_decode;

/**
 * A document checked against its format's JSON Schema (`tkotosz/turnout-schemas`): what is wrong
 * with it, the first few things, or null when nothing is.
 */
final class SchemaCheck
{
    /** How many things wrong are told, at most. */
    private const int TOLD = 3;

    /** @var array<string, object> each format's schema, read once */
    private array $schemas = [];

    private readonly Validator $validator;

    public function __construct()
    {
        // one more than told: to know there are more
        $this->validator = new Validator(max_errors: self::TOLD + 1);
    }

    /** @param Library::PIPELINE|Library::TRACE $format */
    public function problem(string $format, stdClass $document): ?string
    {
        $error = $this->validator->validate($document, $this->schema($format))->error();
        if ($error === null) {
            return null;
        }
        $wrong = [];
        // by where (a JSON pointer: `/outcome`), the first thing wrong there
        foreach (new ErrorFormatter()->format($error, multiple: false) as $where => $message) {
            $wrong[] = "$where " . (is_string($message) ? $message : 'is wrong');
        }
        $told = implode('; ', array_slice($wrong, 0, self::TOLD));

        return count($wrong) > self::TOLD ? "$told (and more)" : $told;
    }

    private function schema(string $format): object
    {
        if (!isset($this->schemas[$format])) {
            $schema = json_decode(file_get_contents((string) Schemas::of($format)));
            if (!is_object($schema)) {
                throw new UnexpectedValueException("The JSON Schema of $format is not an object");
            }
            $this->schemas[$format] = $schema;
        }

        return $this->schemas[$format];
    }
}
