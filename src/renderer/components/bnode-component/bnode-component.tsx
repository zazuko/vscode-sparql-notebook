import { useEffect, useState } from 'react';

import { Term } from '../../model/sparql-result-json.model';
import { shrinkBnode } from './shrink-bnode';

interface BNodeComponentProps {
    term: Term;
}

 
export const BNodeComponent: React.FC<BNodeComponentProps> = ({ term }) => {
    const [blankNode, setBlankNode] = useState<BlankNode | null>(null);

    useEffect(() => {
        if (term && term.value) {
            if (term.type !== 'bnode') {
                throw new Error('Term is not a blank node');
            }

            const value = shrinkBnode(term.value);


            const bNode: BlankNode = {
                value
            };

            setBlankNode(bNode);
            return;
        }
        setBlankNode(null);
    }, [term]);


    return (
        <div style={{ display: 'flex', flexDirection: 'row' }}>
            <span title="Blank Node">{blankNode?.value}</span>
        </div>
    );
};

interface BlankNode {
    value: string;
}