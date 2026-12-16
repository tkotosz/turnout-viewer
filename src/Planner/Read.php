<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use function Safe\preg_match;

/** Reading a plan the planner's page sent (decoded JSON): each value checked, or an InvalidPlan saying where. */
final class Read
{
    private function __construct()
    {
    }

    /**
     * @return array<array-key, mixed>
     * @throws InvalidPlan
     */
    public static function object(mixed $data, string $what): array
    {
        return is_array($data) && !array_is_list($data) ? $data : throw new InvalidPlan("$what is not an object");
    }

    /**
     * @param array<array-key, mixed> $data
     * @throws InvalidPlan
     */
    public static function text(array $data, string $key, string $where): string
    {
        $value = $data[$key] ?? null;

        return is_string($value) && trim($value) !== ''
            ? $value
            : throw new InvalidPlan("$where: no $key");
    }

    /**
     * @param array<array-key, mixed> $data
     * @throws InvalidPlan
     */
    public static function className(array $data, string $key, string $where): string
    {
        $class = ltrim(self::text($data, $key, $where), '\\');

        return preg_match(TypeText::CLASS_NAME, $class) === 1
            ? $class
            : throw new InvalidPlan("$where: $key is not a class's name: \"$class\"");
    }

    /**
     * @param array<array-key, mixed> $data
     * @throws InvalidPlan
     */
    public static function type(array $data, string $key, string $where): string
    {
        $type = trim(self::text($data, $key, $where));

        return preg_match(TypeText::ALLOWED, $type) === 1
            ? $type
            : throw new InvalidPlan("$where: $key is not a type: \"$type\"");
    }

    /**
     * @param array<array-key, mixed> $data
     * @return list<mixed>
     * @throws InvalidPlan
     */
    public static function list(array $data, string $key, string $where, bool $optional = false): array
    {
        $value = $data[$key] ?? ($optional ? [] : null);

        return is_array($value) && array_is_list($value) ? $value : throw new InvalidPlan("$where: no list $key");
    }
}
