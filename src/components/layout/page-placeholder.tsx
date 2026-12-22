interface PagePlaceholderProps {
    title: string;
    description: string;
}

export function PagePlaceholder({ title, description }: PagePlaceholderProps) {
    return (
        <div className="mx-auto w-full max-w-[1600px] px-5 py-6 lg:px-8">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>

            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
    );
}
