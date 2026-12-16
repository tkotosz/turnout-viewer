<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use Composer\Autoload\ClassLoader;

use function Safe\copy;
use function Safe\mkdir;
use function Safe\scandir;
use function Safe\tempnam;
use function Safe\unlink;

/**
 * The project the planner's tests plan in (`project/`, namespace `Shop\`): its classes loaded, and
 * copies of it to write into.
 */
final class Shop
{
    public const string ROOT = __DIR__ . '/project';

    private static bool $loaded = false;

    private function __construct()
    {
    }

    /** Its classes loadable, as the planner's server has them with the project's autoloader. */
    public static function load(): void
    {
        if (!self::$loaded) {
            $loader = new ClassLoader();
            $loader->addPsr4('Shop\\', self::ROOT . '/src/');
            $loader->register();
            self::$loaded = true;
        }
    }

    /** A copy of it in a folder of its own (its composer.json, .env and src/); remove it with Given::remove(). */
    public static function copy(): string
    {
        $root = tempnam(sys_get_temp_dir(), 'turnout-planner-shop-');
        unlink($root);
        self::copied(self::ROOT, $root);

        return $root;
    }

    private static function copied(string $from, string $to): void
    {
        mkdir($to, 0777, true);
        foreach (array_diff(scandir($from), ['.', '..']) as $entry) {
            is_dir("$from/$entry") ? self::copied("$from/$entry", "$to/$entry") : copy("$from/$entry", "$to/$entry");
        }
    }
}
