<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('job_order_items', function (Blueprint $table) {
            if (!Schema::hasColumn('job_order_items', 'condition')) {
                $table->string('condition', 100)->nullable()->after('description');
            }
        });
    }

    public function down(): void
    {
        Schema::table('job_order_items', function (Blueprint $table) {
            if (Schema::hasColumn('job_order_items', 'condition')) {
                $table->dropColumn('condition');
            }
        });
    }
};
